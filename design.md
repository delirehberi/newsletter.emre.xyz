# Design System — Nostr Newsletter SaaS (Light Mode)

A locked design system for the Nostr Newsletter application. Every page redesign reads this file before emitting code. Do not regenerate per page — extend or amend this file when the system needs to grow.

/* Hallmark · genre: modern-minimal · macrostructure: Workbench/Marquee · design-system: design.md · theme: Light-Alabaster/Amber · designed-as-app */

## Genre
modern-minimal (engineered for writers, journalists, Nostr creators, and newsletter curators).

## Macrostructure Family
- **Marketing / Landing**: Marquee Hero + Interactive Synthesis Telemetry Workbench + Responsive Template Previews + Sat-Based Tier Grid + Statement Footer.
- **App & Admin Pages**: Workbench with dense data cards, real-time edge queue gauges, clean table states, and lightning payment surfaces.

## Theme & Palette (OKLCH - Clean Light)
- `--color-paper`:       oklch(0.985 0.003 90);  /* #faf9f6 Warm Alabaster */
- `--color-paper-2`:     oklch(1.000 0.000 0);   /* #ffffff Pure White Surface */
- `--color-paper-3`:     oklch(0.955 0.006 90);  /* #f2f0ea Soft Hover Surface */
- `--color-ink`:         oklch(0.160 0.020 260); /* #1a1d24 Deep Charcoal Ink */
- `--color-ink-2`:       oklch(0.420 0.025 260); /* #525c6e Medium Slate Subtitle */
- `--color-ink-3`:       oklch(0.620 0.015 260); /* #8c96a5 Subtle Caption/Label */
- `--color-rule`:        oklch(0.890 0.008 90);  /* #e2dfd7 Hairline Border */
- `--color-rule-subtle`: oklch(0.935 0.005 90);  /* #edebe4 Faint Divider */
- `--color-accent`:      oklch(0.620 0.180 55);  /* #d97706 Warm Lightning Amber/Brass */
- `--color-accent-ink`:  oklch(0.990 0.000 0);   /* #ffffff White On-Accent */
- `--color-accent-hover`:oklch(0.560 0.190 55);  /* #b45309 Deep Amber Hover */
- `--color-focus`:       oklch(0.620 0.180 55);  /* Focus Ring */
- `--color-success`:     oklch(0.550 0.180 155); /* #059669 Emerald Green */
- `--color-error`:       oklch(0.580 0.220 25);  /* #e11d48 Crimson Rose */

## Typography
- **Display**: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif
  - Weight: 600 / 700
  - Style: Strictly Roman (`font-style: normal` — zero italic headers)
- **Body**: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif
  - Weight: 400 / 500 / 600
- **Mono**: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace
  - Used for: npub, hex keys, relay URLs, sat balances, timestamps, and JSON payloads.

## Spacing Scale
4-point named scale:
- `--space-3xs`: 0.25rem (4px)
- `--space-2xs`: 0.5rem  (8px)
- `--space-xs`:  0.75rem (12px)
- `--space-sm`:  1rem    (16px)
- `--space-md`:  1.5rem  (24px)
- `--space-lg`:  2rem    (32px)
- `--space-xl`:  3rem    (48px)
- `--space-2xl`: 4.5rem  (72px)
- `--space-3xl`: 6rem    (96px)

## Motion Stance
- **Motion-Cut Discipline**: Short, crisp microtransitions (`150ms - 200ms`), cubic-bezier(0.16, 1, 0.3, 1).
- **Reduced Motion**: Full fallback via `@media (prefers-reduced-motion: reduce)` with zero layout shifts.
- **Zero AI-slop Glows**: No large blurry radial gradient blobs or endless pulsing halos.

## Microinteractions & 8-State Rigor
Every interactive button, input, card, and tab must implement:
1. `default`: Clean hairline border, crisp surface.
2. `hover`: Subtle surface brightening or tint, micro-scale (1.01).
3. `focus-visible`: High-visibility ring with `var(--color-focus)` and 2px offset.
4. `active`: Micro-scale depression (`translateY(1px)`).
5. `disabled`: Opacity 0.45, `cursor-not-allowed`, non-reactive.
6. `loading`: Inline spinner or status pulse, aria-busy="true".
7. `error`: Crimson hairline border, clear error hint text.
8. `success`: Emerald accent dot or badge checkmark.

## CTA Voice
- **Primary CTA**: Solid Warm Lightning Amber (`bg-[var(--color-accent)] text-[var(--color-accent-ink)] font-semibold`). Action verbs only: "Connect with Nostr", "Create Digest", "Top Up Sats".
- **Secondary CTA**: Hairline bordered white surface (`border border-[var(--color-rule)] bg-[var(--color-paper-2)] text-[var(--color-ink)] hover:bg-[var(--color-paper-3)]`).
