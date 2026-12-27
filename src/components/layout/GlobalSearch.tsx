import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { HiOutlineMagnifyingGlass } from 'react-icons/hi2'
import { cn } from '../../lib/cn'
import { primaryNav } from '../../config/navigation'
import { canAccessRoute, canPerform } from '../../auth/roles'
import { fetchInstitutions, isUuid } from '../../api'

type Suggestion = { kind: string; label: string; hint: string; href: string }

/**
 * Name-first global search (⌘K / Ctrl-K): institutions by name
 * (live BFF list, role permitting), pages by name, actions the
 * role may file, and settlements by reference — a pasted ID is
 * one route in, never the primary label. Arrow keys + Enter pick
 * a result; Escape clears.
 */
export function GlobalSearch({ roles }: { roles?: string[] }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const [institutions, setInstitutions] = useState<Array<{ id: string; name: string }>>([])

  useEffect(() => { setQuery(''); setOpen(false); setHighlight(0) }, [pathname])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const q = query.trim().toLowerCase()
  useEffect(() => {
    if (q.length < 2 || !canAccessRoute(roles, '/institutions')) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      fetchInstitutions()
        .then((rows) => {
          if (cancelled) return
          setInstitutions(
            rows
              .filter((row) => (row.name ?? '').toLowerCase().includes(q))
              .slice(0, 5)
              .map((row) => ({ id: row.institutionId ?? row.id, name: row.name ?? row.id })),
          )
        })
        .catch(() => {
          if (!cancelled) setInstitutions([])
        })
    }, 150)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [q, roles])

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!q) return []
    const institutionHits: Suggestion[] = (q.length < 2 ? [] : institutions).map((row) => ({
      kind: 'Institution',
      label: row.name,
      hint: 'Institution',
      href: `/institutions/${row.id}`,
    }))
    const pages: Suggestion[] = primaryNav
      .filter((item) => canAccessRoute(roles, item.href))
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) || item.section.toLowerCase().includes(q),
      )
      .slice(0, 6)
      .map((item) => ({ kind: 'Page', label: item.label, hint: item.section, href: item.href }))
    const actions: Suggestion[] = []
    if (canPerform(roles, 'mutate') && 'create institution'.includes(q)) {
      actions.push({
        kind: 'Action',
        label: 'Create institution',
        hint: 'Filing only',
        href: '/institutions?create=1',
      })
    }
    if (canPerform(roles, 'mutate') && ('file pause'.includes(q) || 'kill switch'.includes(q))) {
      actions.push({
        kind: 'Action',
        label: 'File pause (kill switch)',
        hint: 'Dual control',
        href: '/config',
      })
    }
    const trimmed = query.trim()
    const settlement: Suggestion = isUuid(trimmed)
      ? { kind: 'Settlement', label: 'Open settlement', hint: 'By ID', href: `/settlements/${encodeURIComponent(trimmed)}` }
      : {
          kind: 'Settlement',
          label: `Search settlements for “${trimmed}”`,
          hint: 'Reference or ID',
          href: `/settlements?q=${encodeURIComponent(trimmed)}`,
        }
    return [...institutionHits, ...actions, ...pages, settlement]
  }, [q, query, roles, institutions])

  const go = (suggestion: Suggestion | undefined) => {
    if (!suggestion) return
    setOpen(false)
    setQuery('')
    navigate(suggestion.href)
  }

  return (
    <div className="relative w-full min-w-0 max-w-[460px]">
      <HiOutlineMagnifyingGlass
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted"
        aria-hidden
      />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={open && suggestions.length > 0}
        aria-controls="global-search-results"
        aria-label="Search institutions by name, pages, settlements by reference or ID"
        placeholder="Search…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
          setHighlight(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setQuery('')
            setOpen(false)
          } else if (event.key === 'ArrowDown') {
            event.preventDefault()
            setHighlight((h) => Math.min(h + 1, suggestions.length - 1))
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setHighlight((h) => Math.max(h - 1, 0))
          } else if (event.key === 'Enter') {
            event.preventDefault()
            go(suggestions[highlight] ?? suggestions[0])
          }
        }}
        className="w-full h-8 rounded-[var(--radius-control)] border border-line bg-canvas-subtle py-1.5 transition-colors focus:bg-canvas-elevated pl-9 pr-3 sm:pr-14 text-sm text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none"
      />
      <kbd
        className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-[var(--radius-control)] border border-line bg-canvas-elevated px-1.5 py-0.5 text-caption text-fg-muted sm:block"
        aria-hidden
      >
        ⌘K
      </kbd>
      {open && suggestions.length > 0 ? (
        <ul
          id="global-search-results"
          role="listbox"
          className="glass-strong absolute inset-x-0 top-full z-40 mt-1.5 max-h-[70dvh] overflow-y-auto overflow-x-hidden rounded-[var(--radius-panel)] border border-line py-1 shadow-[var(--shadow)]"
        >
          {suggestions.map((suggestion, index) => (
            <li key={`${suggestion.href}-${suggestion.label}`} role="option" aria-selected={index === highlight}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => go(suggestion)}
                onMouseEnter={() => setHighlight(index)}
                className={cn(
                  'flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-fg',
                  index === highlight && 'bg-canvas',
                )}
              >
                <span className="w-[58px] shrink-0 min-[420px]:w-[86px] text-caption uppercase tracking-widest text-accent-text">
                  {suggestion.kind}
                </span>
                <span className="min-w-0 flex-1 truncate">{suggestion.label}</span>
                <span className="hidden shrink-0 text-xs text-fg-muted min-[420px]:block">{suggestion.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
