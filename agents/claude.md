***REMOVED*** Claude — Admin Console

Before writing UI code:

1. Read `ARCHITECTURE.md` and `DESIGN_GUIDE.md` in this repo root.
2. Stack: React 19, Vite 8, Tailwind v4, HeroUI **v3 only** (compound components, no Provider).
3. Prefer lazy routes in `src/routes/index.tsx` and `PageHeader` for new pages.
4. Shared tokens/ui: this repo (Admin) is the canonical source — edit here, then sync outward with `bash tools/sync-ui.sh /path/to/<portal>`. Never mirror from developer-portal.
5. Validate visually at `/_ui` in light and dark mode.