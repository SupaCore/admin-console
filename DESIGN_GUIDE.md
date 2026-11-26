***REMOVED*** SupaCore Portal Design Guide

Institutional dashboard UX for **Admin Console**. Siblings share tokens and HeroUI usage; navigation and copy differ per product.

***REMOVED******REMOVED*** Visual references

Stripe Dashboard, Circle Console, Ripple institutional consoles — high contrast, restrained chrome, purple accent for primary actions only.

***REMOVED******REMOVED*** Principles

1. **Simplicity** — One primary action per surface; generous whitespace.
2. **Luxury** — Outfit typeface, squircle radii (`--radius-control`, `--radius-panel`), 150–200ms transitions.
3. **Discipline** — Status chips must reflect verified capability state, not marketing aspiration.

***REMOVED******REMOVED*** Color (light / dark)

| Token | Role |
|-------|------|
| `--accent` `***REMOVED***6b2bff` | Primary brand / focus |
| `--canvas`, `--fg` | Page background & text |
| `--line` | Borders, sidebar divider |
| `--fg-muted` | Secondary labels |

Toggle via `ThemeProvider` (`localStorage` key `supacore-theme`). Verify both modes on `/_ui`.

***REMOVED******REMOVED*** Typography

`@fontsource/outfit` weights 400–700. Page titles: `text-2xl font-semibold`. Nav: `text-sm font-medium`.

***REMOVED******REMOVED*** Layout

- Fixed sidebar (240px) / collapsible on mobile overlay
- 56px top bar with theme toggle and account placeholder
- Content max readability: prefer cards in grids, not dense tables without purpose

***REMOVED******REMOVED*** HeroUI v3 rules

- **No** HeroUI v2 patterns (`HeroUIProvider`, flat `Card title=` props).
- Use compound components: `Card.Header`, `Select.Trigger`, `Alert.Content`.
- Prefer `onPress` on `Button` over `onClick`.
- Import order in CSS: `tailwindcss` then `@heroui/styles` then tokens.

***REMOVED******REMOVED*** Building new screens

1. Read this file and `ARCHITECTURE.md`.
2. Add lazy route + page under `src/pages/`.
3. Reuse `PageHeader`, HeroUI `Card`/`Chip`/`Button`.
4. Extend `/_ui` when introducing new primitives.