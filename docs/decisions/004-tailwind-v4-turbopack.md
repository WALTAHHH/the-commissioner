# 004: Styling: Tailwind v4 + shadcn/ui, Turbopack loader required

Date: 2026-11. Recorded by Hermanito before the Web Factory handover; moved here from the root `decisions.md` on 2026-12-14.

## Context
Chose a styling stack for the Next.js 16 app.

## Decision
Tailwind v4 + shadcn/ui. Turbopack loader (`@tailwindcss/turbopack`) registered in `next.config.ts`.

## Alternatives
Tailwind v3, plain CSS, Chakra UI.

## Rationale
Tailwind v4 CSS-first config is cleaner; shadcn/ui provides accessible unstyled components we can theme. Turbopack is required for `next build` with Next.js 16+.

## Consequences
Without the Turbopack loader, `globals.css` ships verbatim and the production build is completely unstyled. `@tailwindcss/turbopack` must be in `devDependencies`.
