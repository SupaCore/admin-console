import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Vitest runs with the repo root as cwd (package scripts, CI), same
// pattern as src/styles/tokens.test.ts: assert on the file's contents.
const nginxConf = readFileSync('nginx.conf', 'utf8')

function locationBlock(header: string): string {
  const start = nginxConf.indexOf(header)
  if (start === -1) throw new Error(`nginx.conf: no "${header}" block`)
  const open = nginxConf.indexOf('{', start)
  let depth = 0
  for (let i = open; i < nginxConf.length; i++) {
    if (nginxConf[i] === '{') depth++
    if (nginxConf[i] === '}') depth--
    if (depth === 0) return nginxConf.slice(open, i + 1)
  }
  throw new Error(`nginx.conf: unbalanced "${header}" block`)
}

/**
 * Regression guard for the /assets deep-link bug (14 Dec 2026): the SPA
 * route /assets collides with the Vite dist /assets/ chunk directory.
 * try_files $uri/ matched the directory and nginx 301'd to an absolute
 * http://host:8080/assets/ URL, which is broken behind the TLS ingress.
 */
describe('nginx SPA serving (assets deep-link regression)', () => {
  it('redirects are relative, never leaking the internal :8080 origin', () => {
    expect(nginxConf).toContain('absolute_redirect off;')
    expect(nginxConf).toContain('port_in_redirect off;')
  })

  it('exact /assets and /assets/ serve the shell with no-cache headers', () => {
    for (const header of ['location = /assets {', 'location = /assets/ {']) {
      const block = locationBlock(header)
      expect(block).toContain('rewrite ^ /index.html break;')
      expect(block).toContain('add_header Cache-Control "no-cache, must-revalidate" always;')
    }
  })

  it('hashed chunks under /assets/ stay immutable-cached', () => {
    const block = locationBlock('location /assets/ {')
    expect(block).toContain('expires 1y;')
    expect(block).toContain('add_header Cache-Control "public, immutable";')
  })

  it('the SPA fallback never probes $uri/ (no directory 301s)', () => {
    const block = locationBlock('location / {')
    expect(block).toContain('try_files $uri /index.html;')
    expect(block).not.toContain('try_files $uri $uri/')
  })
})
