import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTelemetry,
  initTelemetry,
  recordApiTiming,
  scrubPath,
  scrubText,
  setActiveTelemetryForTests,
  type TelemetrySignal,
} from './telemetry'

type SentBatch = { signal: TelemetrySignal; payload: Record<string, unknown> }

function capturingTransport(sent: SentBatch[]) {
  return async (signal: TelemetrySignal, body: Uint8Array) => {
    sent.push({ signal, payload: JSON.parse(new TextDecoder().decode(body)) })
    return true
  }
}

afterEach(() => {
  setActiveTelemetryForTests(null)
  vi.unstubAllEnvs()
})

describe('scrubPath', () => {
  it('strips origin, query string and fragment', () => {
    expect(scrubPath('https://api.example.invalid/api/v1/admin/overview?token=abc#x')).toBe(
      '/api/v1/admin/overview',
    )
    expect(scrubPath('/api/v1/admin/audit/records?page=2&size=50')).toBe(
      '/api/v1/admin/audit/records',
    )
  })

  it('templates ID-looking segments', () => {
    expect(
      scrubPath('/api/v1/admin/settlements/550e8400-e29b-41d4-a716-446655440000'),
    ).toBe('/api/v1/admin/settlements/:id')
    expect(scrubPath('/ledger/journals/12345')).toBe('/ledger/journals/:id')
    expect(scrubPath('/api/v1/admin/keys/0123456789abcdef0123456789abcdef')).toBe(
      '/api/v1/admin/keys/:id',
    )
    expect(scrubPath('/settlements')).toBe('/settlements')
  })
})

describe('scrubText', () => {
  it('redacts credential-looking substrings', () => {
    const scrubbed = scrubText(
      'failed Bearer abc.def.ghi token=xyz123 Authorization: hunter2 https://x.invalid/cb?code=secretcode&next=/',
      500,
    )
    expect(scrubbed).not.toContain('abc.def.ghi')
    expect(scrubbed).not.toContain('xyz123')
    expect(scrubbed).not.toContain('hunter2')
    expect(scrubbed).not.toContain('secretcode')
    expect(scrubbed).toContain('[redacted]')
  })

  it('truncates long text', () => {
    expect(scrubText('a'.repeat(100), 10)).toBe(`${'a'.repeat(10)}…[truncated]`)
  })
})

describe('createTelemetry', () => {
  it('exports API/route timing spans as OTLP JSON with scrubbed attributes', async () => {
    const sent: SentBatch[] = []
    const telemetry = createTelemetry({
      apiBaseUrl: 'https://api.example.invalid',
      transport: capturingTransport(sent),
    })
    telemetry.recordApiTiming({
      method: 'GET',
      path: '/api/v1/admin/settlements/550e8400-e29b-41d4-a716-446655440000?expand=all',
      status: 200,
      durationMs: 123,
    })
    telemetry.recordRouteTiming('/ledger/journals/999', 45)
    await telemetry.flush()
    await telemetry.shutdown()

    expect(sent).toHaveLength(1)
    expect(sent[0].signal).toBe('traces')
    const raw = JSON.stringify(sent[0].payload)
    expect(raw).toContain('admin-console')
    expect(raw).toContain('api GET /api/v1/admin/settlements/:id')
    expect(raw).toContain('route /ledger/journals/:id')
    expect(raw).not.toContain('550e8400')
    expect(raw).not.toContain('expand=all')
    const resourceSpans = sent[0].payload.resourceSpans as Array<Record<string, unknown>>
    expect(Array.isArray(resourceSpans)).toBe(true)
  })

  it('exports errors as OTLP log records with scrubbed message and stack', async () => {
    const sent: SentBatch[] = []
    const telemetry = createTelemetry({
      apiBaseUrl: 'https://api.example.invalid',
      transport: capturingTransport(sent),
    })
    telemetry.recordError(new Error('boom Bearer abc.def.ghi'), 'window.onerror')
    telemetry.recordError('string failure token=xyz123', 'unhandledrejection')
    await telemetry.flush()
    await telemetry.shutdown()

    expect(sent).toHaveLength(1)
    expect(sent[0].signal).toBe('logs')
    const raw = JSON.stringify(sent[0].payload)
    expect(raw).toContain('boom')
    expect(raw).toContain('window.onerror')
    expect(raw).toContain('unhandledrejection')
    expect(raw).not.toContain('abc.def.ghi')
    expect(raw).not.toContain('xyz123')
    expect(sent[0].payload.resourceLogs).toBeDefined()
  })

  it('drops silently when the transport fails', async () => {
    const telemetry = createTelemetry({
      apiBaseUrl: 'https://api.example.invalid',
      transport: async () => {
        throw new Error('network down')
      },
    })
    expect(() => telemetry.recordError(new Error('boom'), 'test')).not.toThrow()
    telemetry.recordApiTiming({ method: 'GET', path: '/x', status: 0, durationMs: 1 })
    await expect(telemetry.flush()).resolves.toBeUndefined()
    await expect(telemetry.shutdown()).resolves.toBeUndefined()
  })

  it('caps error volume per minute', async () => {
    const sent: SentBatch[] = []
    const telemetry = createTelemetry({
      apiBaseUrl: 'https://api.example.invalid',
      transport: capturingTransport(sent),
    })
    for (let i = 0; i < 40; i += 1) {
      telemetry.recordError(new Error(`boom ${i}`), 'test')
    }
    // Batches export 16 records per flush; drain the queue.
    await telemetry.flush()
    await telemetry.flush()
    await telemetry.flush()
    await telemetry.shutdown()
    const raw = JSON.stringify(sent.map((batch) => batch.payload))
    expect(raw).toContain('boom 29')
    expect(raw).not.toContain('boom 30')
  })
})

describe('initTelemetry', () => {
  it('is a silent no-op when the flag is unset', () => {
    vi.stubEnv('VITE_TELEMETRY_ENABLED', '')
    vi.stubEnv('VITE_API_URL', 'https://api.example.invalid')
    expect(initTelemetry()).toBe(false)
    expect(() =>
      recordApiTiming({ method: 'GET', path: '/x', status: 200, durationMs: 1 }),
    ).not.toThrow()
  })

  it('is a silent no-op when the API URL is unconfigured', () => {
    vi.stubEnv('VITE_TELEMETRY_ENABLED', 'true')
    vi.stubEnv('VITE_API_URL', '')
    expect(initTelemetry()).toBe(false)
  })
})
