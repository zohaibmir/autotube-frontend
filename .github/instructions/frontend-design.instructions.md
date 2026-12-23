---
description: "Use when designing, reviewing, or testing React pages, components, responsive layouts, accessibility, visual hierarchy, or frontend agent workflows. Enforces GitHub Primer principles for robust and inclusive product UI."
name: "Frontend Design System"
applyTo: ["src/**", "e2e/**", "scripts/**", "tailwind.config.js"]
---

# Frontend Design Guidelines

Use GitHub Primer's design-system approach: build flexible, repeatable patterns from stable foundations, audit related use cases, and favor reusable primitives over one-off overrides.

## Foundations

- Use existing design tokens, spacing, typography, icons, and component patterns before introducing new styles.
- Inter is the interface font. Noto Serif is reserved for editorial quotations only.
- Use Lucide icons for controls; do not draw custom SVG icons when an existing icon fits.
- Keep public UI distinct from authenticated `/app/*` operational UI. Scope visual changes so one surface does not restyle the other.

## Layout

- Start from the user's task and information hierarchy, not a generic landing-page formula.
- Prefer useful asymmetry, open editorial rows, and full-width bands over nested cards.
- Use cards only for repeated items, framed tools, or clear grouped interactions.
- Keep stable dimensions for toolbars, inputs, buttons, status indicators, and media.
- Support 320px mobile through desktop widths without horizontal overflow, clipped labels, or overlap.

## Interaction

- Every interactive control must have a visible focus state, accessible name, keyboard behavior, loading state, error state, and disabled state where relevant.
- Do not communicate state by color alone; pair it with text, icon, position, or motion.
- Respect reduced motion and avoid decorative animation that delays or obscures the task.
- Preserve existing routes, forms, API behavior, SEO, and analytics while changing presentation.

## Accessibility and Quality

- Meet WCAG 2.2 AA contrast and semantics, including open menus, dialogs, banners, and inverse CTA surfaces.
- Check actual rendered computed styles in Playwright, not only utility classes or source inspection.
- Test every changed route at 320px, tablet, and desktop widths, including overflow and keyboard paths.
- Add or update focused Playwright coverage for regressions discovered during design work.

## Delivery

- Keep changes local and reversible; preserve unrelated work in the repository.
- Update the UI baseline and change log after meaningful visual-system changes.
- Validate with type-check, production build, focused lint, route smoke tests, screenshots, and accessibility tests.
