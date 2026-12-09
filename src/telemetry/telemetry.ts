import { SpanKind, SpanStatusCode, type Tracer } from '@opentelemetry/api'
import { SeverityNumber, type Logger } from '@opentelemetry/api-logs'
import { ExportResultCode, setGlobalErrorHandler, type ExportResult } from '@opentelemetry/core'
import { JsonLogsSerializer, JsonTraceSerializer } from '@opentelemetry/otlp-transformer'
import { resourceFromAttributes } from '@opentelemetry/resources'
import {
  BatchLogRecordProcessor,
  LoggerProvider,
  type LogRecordExporter,
  type ReadableLogRecord,
} from '@opentelemetry/sdk-logs'
import {
  BatchSpanProcessor,
  TracerProvider,
  type ReadableSpan,
  type SpanExporter,
} from '@opentelemetry/sdk-trace'
import { getApiBaseUrl } from '../config/env'

/**
 * A5 console telemetry (founder mandate 8 Dec 2026; sink ADR
 * D-2026-12-07-57): frontend error reporting + performance timing to
 * the existing in-cluster OTel Collector, via the gateway's
 * authenticated telemetry ingest
 * (POST /api/v1/admin/telemetry/v1/{traces,logs}). The collector is
 * in-cluster only, so the browser never talks to it directly.
 *
 * What is collected — and nothing else:
 * - Errors: window.onerror, unhandledrejection and the React error
 *   boundary, as OTel log records (severity ERROR) with a scrubbed
 *   message/stack, the error type, the capture source and the
 *   templated route path.
 * - Timings: navigation, route-change and API-call durations as
 *   OTel spans with method, templated path, HTTP status and
 *   duration attributes.
 * No user or institution identifiers, no request/response bodies,
 * no headers, no cookies, no tokens. URLs are stripped of query
 * strings and fragments and ID-looking path segments are templated
 * (see scrubPath); free text is redacted and truncated (scrubText).
 *
 * Transport note: the stock OTLP/HTTP exporters cannot send
 * credentials or the CSRF header, and the gateway ingest requires
 * the session cookie — so this module uses the standard OTel SDK
 * providers/batch processors/serializers with a small credentialed
 * fetch transport. Every failure is a silent drop: telemetry must
 * never break, slow or spam the console.
 *
 * Enablement: only when VITE_TELEMETRY_ENABLED=true at build time
 * (and VITE_API_URL is configured). Anything else is a clean,
 * silent no-op, so the console can deploy before the gateway
 * ingest and collector wiring without emitting a single request.
 */

export type TelemetrySignal = 'traces' | 'logs'

export type TelemetryTransport = (signal: TelemetrySignal, body: Uint8Array) => Promise<boolean>

export type TelemetryConfig = {
  /** Gateway base URL (no trailing slash), e.g. VITE_API_URL. */
  apiBaseUrl: string
  /** Test seam; defaults to the credentialed fetch transport. */
  transport?: TelemetryTransport
}

export type ApiTiming = {
  method: string
  path: string
  /** HTTP status, or 0 when the call never got a response. */
  status: number
  durationMs: number
}

const MAX_MESSAGE_CHARS = 500
const MAX_STACK_CHARS = 2000
const MAX_ERRORS_PER_MINUTE = 30
const BATCH_SIZE = 16
const QUEUE_SIZE = 256
const FLUSH_DELAY_MS = 5000
const EXPORT_TIMEOUT_MS = 5000
/** Browsers cap cumulative keepalive bodies at ~64 KiB. */
const KEEPALIVE_MAX_BYTES = 60 * 1024

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NUMERIC_SEGMENT = /^\d+$/
const LONG_HEX_SEGMENT = /^[0-9a-f]{16,}$/i

/**
 * Template a path or URL for telemetry: drop origin, query string
 * and fragment, and replace ID-looking segments (UUID, numeric,
 * long hex) with `:id` so record IDs never leave the browser and
 * span names stay low-cardinality.
 */
export function scrubPath(pathOrUrl: string): string {
  let path = pathOrUrl
  try {
    path = new URL(pathOrUrl, 'http://telemetry.invalid').pathname
  } catch {
    path = pathOrUrl.split(/[?#]/)[0]
  }
  const templated = path
    .split('/')
    .map((segment) =>
      UUID_SEGMENT.test(segment) || NUMERIC_SEGMENT.test(segment) || LONG_HEX_SEGMENT.test(segment)
        ? ':id'
        : segment,
    )
    .join('/')
  return templated.startsWith('/') ? templated : `/${templated}`
}

/**
 * Redact credential-looking substrings from free text (error
 * messages and stacks) and truncate. This is defence in depth: the
 * console holds no tokens by design, but an error message must
 * never become the channel that leaks one.
 */
export function scrubText(text: string, maxChars: number): string {
  const redacted = text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(
      /\b(authorization|cookie|set-cookie|x-csrf-token|access[_-]?token|refresh[_-]?token|id[_-]?token|token|secret|password|api[_-]?key)\b(\s*[:=]\s*|\s+)[^\s,;"']+/gi,
      '$1$2[redacted]',
    )
    .replace(/([?&](?:token|secret|password|key|code|state)=)[^&\s"']+/gi, '$1[redacted]')
  return redacted.length > maxChars ? `${redacted.slice(0, maxChars)}…[truncated]` : redacted
}

function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : null
}

/**
 * Default transport: POST the serialized OTLP JSON batch to the
 * gateway ingest with the session cookie and CSRF header (the same
 * contract as every other console mutation). Resolves false on any
 * failure — callers drop the batch, never retry.
 */
export function fetchTransport(apiBaseUrl: string): TelemetryTransport {
  return async (signal, body) => {
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' })
      const csrfToken = readCsrfToken()
      if (csrfToken) headers.set('X-CSRF-Token', csrfToken)
      const response = await fetch(`${apiBaseUrl}/api/v1/admin/telemetry/v1/${signal}`, {
        method: 'POST',
        headers,
        body: body as BodyInit,
        credentials: 'include',
        keepalive: body.byteLength <= KEEPALIVE_MAX_BYTES,
        signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
      })
      return response.ok
    } catch {
      return false
    }
  }
}

class CredentialedSpanExporter implements SpanExporter {
  private readonly transport: TelemetryTransport

  constructor(transport: TelemetryTransport) {
    this.transport = transport
  }

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    void this.send(spans).then(
      (ok) =>
        resultCallback(
          ok ? { code: ExportResultCode.SUCCESS } : { code: ExportResultCode.FAILED },
        ),
      () => resultCallback({ code: ExportResultCode.FAILED }),
    )
  }

  private async send(spans: ReadableSpan[]): Promise<boolean> {
    const body = JsonTraceSerializer.serializeRequest(spans)
    if (!body || body.byteLength === 0) return true
    return this.transport('traces', body)
  }

  forceFlush(): Promise<void> {
    return Promise.resolve()
  }

  shutdown(): Promise<void> {
    return Promise.resolve()
  }
}

class CredentialedLogExporter implements LogRecordExporter {
  private readonly transport: TelemetryTransport

  constructor(transport: TelemetryTransport) {
    this.transport = transport
  }

  export(logs: ReadableLogRecord[], resultCallback: (result: ExportResult) => void): void {
    void this.send(logs).then(
      (ok) =>
        resultCallback(
          ok ? { code: ExportResultCode.SUCCESS } : { code: ExportResultCode.FAILED },
        ),
      () => resultCallback({ code: ExportResultCode.FAILED }),
    )
  }

  private async send(logs: ReadableLogRecord[]): Promise<boolean> {
    const body = JsonLogsSerializer.serializeRequest(logs)
    if (!body || body.byteLength === 0) return true
    return this.transport('logs', body)
  }

  forceFlush(): Promise<void> {
    return Promise.resolve()
  }

  shutdown(): Promise<void> {
    return Promise.resolve()
  }
}

export type Telemetry = {
  recordError: (error: unknown, source: string) => void
  recordApiTiming: (timing: ApiTiming) => void
  recordRouteTiming: (path: string, durationMs: number) => void
  recordNavigationTiming: () => void
  /** Flush queued batches (tests, page hide). Never rejects. */
  flush: () => Promise<void>
  shutdown: () => Promise<void>
}

/**
 * Build a telemetry instance. Sampling is 100%: this is a
 * low-volume operator console, and the batch queue caps (256
 * records per signal, dropped beyond that) plus the gateway's
 * per-subject rate limit bound the volume. Every public method is
 * failure-silent.
 */
export function createTelemetry(config: TelemetryConfig): Telemetry {
  const transport = config.transport ?? fetchTransport(config.apiBaseUrl)
  const resource = resourceFromAttributes({
    'service.name': 'admin-console',
    'deployment.environment.name': import.meta.env.MODE ?? 'unknown',
  })
  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: new CredentialedSpanExporter(transport),
        maxExportBatchSize: BATCH_SIZE,
        maxQueueSize: QUEUE_SIZE,
        scheduledDelayMillis: FLUSH_DELAY_MS,
        exportTimeoutMillis: EXPORT_TIMEOUT_MS,
      }),
    ],
  })
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({
        exporter: new CredentialedLogExporter(transport),
        maxExportBatchSize: BATCH_SIZE,
        maxQueueSize: QUEUE_SIZE,
        scheduledDelayMillis: FLUSH_DELAY_MS,
        exportTimeoutMillis: EXPORT_TIMEOUT_MS,
      }),
    ],
  })
  const tracer: Tracer = tracerProvider.getTracer('admin-console')
  const logger: Logger = loggerProvider.getLogger('admin-console')

  let errorWindowStart = 0
  let errorsInWindow = 0

  function timingSpan(
    name: string,
    durationMs: number,
    attributes: Record<string, string | number>,
    failed: boolean,
  ): void {
    try {
      const end = Date.now()
      const span = tracer.startSpan(name, {
        kind: SpanKind.INTERNAL,
        startTime: end - Math.max(0, durationMs),
        attributes: { ...attributes, 'duration.ms': Math.round(durationMs) },
      })
      if (failed) span.setStatus({ code: SpanStatusCode.ERROR })
      span.end(end)
    } catch {
      // Telemetry must never break the console.
    }
  }

  return {
    recordError(error, source) {
      try {
        const now = Date.now()
        if (now - errorWindowStart >= 60_000) {
          errorWindowStart = now
          errorsInWindow = 0
        }
        if (errorsInWindow >= MAX_ERRORS_PER_MINUTE) return
        errorsInWindow += 1

        const err = error instanceof Error ? error : new Error(String(error))
        logger.emit({
          severityNumber: SeverityNumber.ERROR,
          severityText: 'ERROR',
          body: scrubText(err.message || err.name, MAX_MESSAGE_CHARS),
          attributes: {
            'exception.type': err.name,
            'exception.message': scrubText(err.message, MAX_MESSAGE_CHARS),
            ...(err.stack
              ? { 'exception.stacktrace': scrubText(err.stack, MAX_STACK_CHARS) }
              : {}),
            'telemetry.source': source,
            ...(typeof window !== 'undefined'
              ? { 'url.path': scrubPath(window.location.pathname) }
              : {}),
          },
        })
      } catch {
        // Telemetry must never break the console.
      }
    },

    recordApiTiming({ method, path, status, durationMs }) {
      const templated = scrubPath(path)
      timingSpan(
        `api ${method} ${templated}`,
        durationMs,
        {
          'http.request.method': method,
          'url.path': templated,
          'http.response.status_code': status,
        },
        status === 0 || status >= 500,
      )
    },

    recordRouteTiming(path, durationMs) {
      const templated = scrubPath(path)
      timingSpan(`route ${templated}`, durationMs, { 'url.path': templated }, false)
    },

    recordNavigationTiming() {
      try {
        if (typeof performance === 'undefined') return
        const [entry] = performance.getEntriesByType(
          'navigation',
        ) as PerformanceNavigationTiming[]
        if (!entry) return
        timingSpan(
          'navigation',
          entry.duration,
          {
            'url.path': scrubPath(
              typeof window !== 'undefined' ? window.location.pathname : '/',
            ),
            'navigation.dom_content_loaded.ms': Math.round(entry.domContentLoadedEventEnd),
            'navigation.load_event.ms': Math.round(entry.loadEventEnd),
            'navigation.transfer_size.bytes': entry.transferSize,
          },
          false,
        )
      } catch {
        // Telemetry must never break the console.
      }
    },

    async flush() {
      try {
        await Promise.allSettled([tracerProvider.forceFlush(), loggerProvider.forceFlush()])
      } catch {
        // Never rejects.
      }
    },

    async shutdown() {
      try {
        await Promise.allSettled([tracerProvider.shutdown(), loggerProvider.shutdown()])
      } catch {
        // Never rejects.
      }
    },
  }
}

let active: Telemetry | null = null
let listenersInstalled = false

/**
 * Initialise the module singleton from build-time config. Returns
 * true when telemetry is active. Disabled (flag unset/false, API
 * URL unconfigured, non-browser, or any init failure) is a clean
 * silent no-op: record* functions below do nothing.
 */
export function initTelemetry(): boolean {
  if (active) return true
  try {
    if (typeof window === 'undefined') return false
    if ((import.meta.env.VITE_TELEMETRY_ENABLED as string | undefined) !== 'true') return false
    let apiBaseUrl: string
    try {
      apiBaseUrl = getApiBaseUrl()
    } catch {
      return false
    }
    // SDK-internal errors must not surface in the console either.
    setGlobalErrorHandler(() => {})
    active = createTelemetry({ apiBaseUrl })

    if (!listenersInstalled) {
      listenersInstalled = true
      window.addEventListener('error', (event) => {
        active?.recordError(event.error ?? event.message, 'window.onerror')
      })
      window.addEventListener('unhandledrejection', (event) => {
        active?.recordError(event.reason, 'unhandledrejection')
      })
      if (document.readyState === 'complete') {
        active.recordNavigationTiming()
      } else {
        window.addEventListener('load', () => active?.recordNavigationTiming(), { once: true })
      }
    }
    return true
  } catch {
    active = null
    return false
  }
}

export function recordError(error: unknown, source: string): void {
  active?.recordError(error, source)
}

export function recordApiTiming(timing: ApiTiming): void {
  active?.recordApiTiming(timing)
}

export function recordRouteTiming(path: string, durationMs: number): void {
  active?.recordRouteTiming(path, durationMs)
}

/** Test seam: replace/reset the singleton. Not used by app code. */
export function setActiveTelemetryForTests(telemetry: Telemetry | null): void {
  active = telemetry
}
