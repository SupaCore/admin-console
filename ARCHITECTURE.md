# Admin Console — Architecture

Independent Vite + React 19 app. Shared UI tokens/components are mirrored from **developer-portal**.

## Purpose

Internal SupaCore operations: tenants, rails configuration, feature controls, operational overview.

## Access

| Item | Value |
|------|--------|
| Audience | SupaCore operators & platform admins |
| Dev port | `5191` |
| Canonical design | No — consume mirror from developer-portal |

## Stack

Same as developer-portal: Vite 8, React 19, Tailwind v4, HeroUI v3, lazy `react-router-dom`.

## Portal-specific routes

| Path | Page |
|------|------|
| `/` | Overview |
| `/tenants` | Tenants |
| `/operations` | Operations |
| `/settings` | Settings |
| `/_ui` | Design system |
| `*` | Not found |

## Mirror workflow

After developer-portal UI changes: `bash ../scripts/mirror-ui.sh`, then commit here with portal-specific edits only in `config/`, `routes/`, `pages/`, `features/`.

## Claim discipline

Operational metrics are placeholders until observability backends are wired.