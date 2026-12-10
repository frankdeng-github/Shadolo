# DESIGN.md — Shadolo Unified Visual & Interaction Contract

> Single source of truth shared by **Google Stitch** (Part A) and **Emil Kowalski Design Engineering Skills** (Parts B & C).

---

## Part A: Visual System (Stitch & Tailwind)

### 1. Atmosphere & Product Intent
- **Product:** **Shadolo** — A calm, precision Chrome Side Panel extension (`380px–420px` width) and lightweight in-page trigger pill that unifies native video/audio shadowing (YouTube) and text-to-speech web article shadowing into one keyboard-first practice loop.
- **Density:** Balanced — generous vertical rhythm around the active practice sentence, compact instrument-grade controls in a pinned bottom dock.
- **Aesthetic Direction:** **Acoustic Studio** — inspired by Teenage Engineering audio hardware, Apple Podcasts editorial clarity, and Linear precision. Warm studio paper in light mode, deep carbon slate in dark mode, hairline dividers, high-contrast tabular metrics, real audio waveforms, and restrained semantic feedback colors.

### 2. Color Palette

#### Light Mode (Warm Studio Paper)
| Token | Descriptive Name | Hex | Functional Role |
| --- | --- | --- | --- |
| `--bg-canvas` | Studio Paper | `#F6F5F1` | Primary Side Panel canvas |
| `--bg-surface` | Pure Card | `#FFFFFF` | Active sentence card, elevated controls, settings sheet |
| `--bg-subtle` | Warm Tint | `#ECEAE3` | Secondary chips, inactive segments, hover fills |
| `--text-primary` | Studio Ink | `#191918` | Active sentence text, headings, primary icons (never `#000000`) |
| `--text-secondary` | Warm Graphite | `#63625D` | Metadata, timestamps, keyboard hint labels, secondary copy |
| `--text-muted` | Soft Stone | `#8C8A83` | Disabled text, placeholders |
| `--border-subtle` | Hairline Warm | `rgba(25, 25, 24, 0.09)` | Card borders, section dividers |
| `--border-strong` | Hairline Crisp | `rgba(25, 25, 24, 0.16)` | Active inputs, focused cards, segmented track border |
| `--accent-source` | Studio Cobalt | `#2B5CE6` | Original audio playback progress, focus rings, active tab |
| `--accent-record` | Recording Vermilion | `#DC3B2E` | Active recording indicator, Push-to-Talk active state, mic meter peak |
| `--semantic-correct` | Match Emerald | `#1E7E4C` | Exact matched word in diff, >=80% score |
| `--semantic-close` | Close Amber | `#B86B11` | Fuzzy/near matched word in diff, 50–79% score |
| `--semantic-missed` | Missed Crimson | `#C4312B` | Missed word (with strikethrough), <50% score |

#### Dark Mode (Carbon Studio)
| Token | Descriptive Name | Hex | Functional Role |
| --- | --- | --- | --- |
| `--bg-canvas` | Deep Carbon | `#141413` | Primary Side Panel canvas |
| `--bg-surface` | Slate Console | `#1E1E1C` | Active sentence card, elevated panels |
| `--bg-subtle` | Charcoal Well | `#282825` | Secondary chips, inactive segments, waveform backdrop |
| `--text-primary` | Warm Alabaster | `#F3F2EE` | Active sentence text, headings |
| `--text-secondary` | Muted Ash | `#9E9C95` | Metadata, timestamps, secondary copy |
| `--text-muted` | Dim Ash | `#6E6C66` | Disabled states |
| `--border-subtle` | Hairline Light | `rgba(243, 242, 238, 0.10)` | Card borders, dividers |
| `--border-strong` | Crisp Light | `rgba(243, 242, 238, 0.18)` | Active controls |
| `--accent-source` | Bright Cobalt | `#5C88FF` | Original audio playback progress, focus rings |
| `--accent-record` | Signal Vermilion | `#F25749` | Recording state & live mic peaks |
| `--semantic-correct` | Bright Emerald | `#38B271` | Exact matched word |
| `--semantic-close` | Warm Amber | `#E39A3B` | Fuzzy/near matched word |
| `--semantic-missed` | Coral Crimson | `#F05D57` | Missed word |

### 3. Typography
- **UI & Sentence Reading Font:** `'Inter', -apple-system, BlinkMacSystemFont, 'Noto Sans SC', 'Hiragino Sans', sans-serif`
- **Editorial Accent / Hero Sentence (Optional Serif for Long Reading):** `'Newsreader', 'Instrument Serif', Georgia, serif` for quote-like empty states; keep active shadowing sentences in crisp `'Inter'` at `18px / 28px` (`font-weight: 500`, tracking `-0.01em`) so English, CJK, and accented Latin remain effortlessly scannable at high speed.
- **Monospace Font:** `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` with `font-variant-numeric: tabular-nums` for timestamps (`01:24.3`), playback rate (`0.85x`), sentence counter (`12 / 48`), score percentage (`92%`), and `<kbd>` shortcut keycaps (`Space`, `R`, `A`, `B`).
- **Scale & Hierarchy:**
  - Header title: `14px` semibold, tight tracking `-0.015em`
  - Active shadowing sentence: `18px` medium, line-height `1.55`, max-width `60ch`
  - Word diff & user spoken text: `16px` regular, line-height `1.6`
  - Micro labels & keycaps: `11px–12px` medium, uppercase tracking `+0.04em` for section headers only

### 4. Spatial & Component Anatomy (Side Panel 380px–420px)
- **Top Bar (`48px` pinned):** Compact brand wordmark + source pill (`YouTube · en-US` or `Article · OpenAI TTS`) + compact tab switcher (`Practice` / `Queue` / `Vault`) + Settings icon trigger.
- **Stage Area (scrollable flex-1):**
  - Source meta strip (sentence index `04 / 28`, caption track or TTS badge, blind-listen toggle `B`, bookmark star).
  - Primary Sentence Card (`rounded-xl`, `16px` padding, subtle hairline border): displays the target sentence (blurred/masked when Blind Listen is active), or word-level colored diff during Compare phase.
  - Acoustic Waveform Deck: dual-track or toggleable A/B bar visualizer (`64` discrete vertical bars, `2px` width, `2px` gap, rounded caps) showing Original playback progress in `--accent-source` and User recording amplitude/playback in `--accent-record`.
  - Live ASR caption strip (muted secondary card) showing real-time interim words + honest privacy badge (`On-device` vs `Google Cloud` vs `Audio-only`).
- **Transport Dock (pinned bottom, never clipped):**
  - Compact instrument strip: Mode segmented pill (`Listen & Repeat` | `Sync Shadow`), Speed selector (`0.7x / 0.85x / 1.0x / 1.15x`), Loop toggle (`1x / 2x / ∞`), Auto-advance toggle.
  - Primary Transport Row: Replay (`R`), Hero Mic / Push-to-Talk button (`Space` / hold `Shift+Space`), Compare A/B (`A`), Next (`N`). Minimum `40px–44px` hit targets.
  - Hover-pausable countdown hairline bar directly above transport buttons during auto-advance.
- **In-Page Floating Trigger Pill (Shadow DOM on web pages):**
  - Compact `32px` height pill (`#191918` ink on light pages / `#F3F2EE` on dark), Shadolo acoustic glyph + `"Shadow"` label + shortcut hint. Appears `8px` above text selection without shifting page layout.

### 5. Layout & Visual Anti-Patterns (Never Do)
- Never use AI purple/violet/cyan neon gradients, glassmorphism overload, or pure `#000000` backgrounds.
- Never use emojis as UI icons; use crisp `16px–18px` Lucide stroke icons (`strokeWidth={1.75}`).
- Never use cliché marketing copy ("Elevate", "Unleash", "AI-Powered Magic").
- Use `min-h-[100dvh]` / `h-[100dvh]` flex column layout for Side Panel so transport controls remain pinned at the bottom across any panel height (`>= 320px` width).

---

## Part B: Interaction & Motion System (Emil Design Engineering)

> **Precedence:** This section strictly overrides any decorative or perpetual-motion conventions from visual generators.

### 1. UI Primitives Policy
- Never hand-roll focus traps, accessible menus, popovers, dialogs, or toast queues.
- Use battle-tested primitives:
  - Dialogs / Sheets / Popovers / Selects / Tabs / Tooltips / Switches: **Radix UI** (`@radix-ui/react-*`)
  - Toasts (TTS cache cleared, saved to Vault, API test result, fallback notice): **Sonner** (`sonner`)

### 2. Frequency Gate (Should It Animate?)
| Interaction Frequency | Rule |
| --- | --- |
| 100+ times/day (keyboard shortcuts `R`/`Space`/`A`/`N`/`B`, Push-to-Talk press, sentence step, blind-mask toggle) | **Zero animation.** Instantaneous `0ms` state response. |
| Tens of times/day (button hover, queue item focus, segmented switch) | Instant or crisp `<= 120ms` opacity/color change. |
| Occasional (Settings sheet, track/TTS dropdowns, floating trigger pill entrance, toasts) | Fast custom `ease-out` (`150–220ms`). |
| Rare (empty state → first loaded queue, session completion summary) | Subtle opacity + `6px` vertical settle (`220ms`). |

### 3. Motion Tokens & Hard Rules
- **Curves:**
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (popovers, sheets, floating trigger pill)
  - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` (on-screen layout/indicator shifts)
- **Durations:** Press feedback `140ms`, popovers/menus `160–200ms`, sheets `220ms`. Never exceed `300ms` for standard controls.
- **Composited Properties Only:** Animate `transform`, `opacity`, and `clip-path` only. Never `transition: all`, `width`, `height`, `top`, or `left`.
  - Auto-advance countdown bar MUST animate via `transform: scaleX(...)` with `transform-origin: left center` (never animating `width`).
- **No Perpetual Loops:** Do **NOT** add infinite CSS pulse, bounce, float, or breathing rings to mic buttons or active badges. Recording activity is represented strictly by real-time microphone amplitude bars driven by Web Audio `AnalyserNode`.
- **Tactile & Spatial Rules:**
  - All clickable buttons: `transform: scale(0.97)` on `:active` (`transition: transform 140ms var(--ease-out)`).
  - Popovers, selects, and the in-page selection pill: enter from `scale(0.95)` + `opacity: 0` (never `scale(0)`), with `transform-origin` anchored toward the trigger (`var(--radix-popper-transform-origin)`).
  - Tooltips: initial hover delay `400ms`, instant `0ms` when gliding between adjacent transport tooltips (`TooltipProvider delayDuration={400} skipDelayDuration={300}`).
  - Gate all hover transitions with `@media (hover: hover) and (pointer: fine)`.
  - Respect `@media (prefers-reduced-motion: reduce)` by disabling transform-based motion while keeping subtle opacity/color clarity.

---

## Part C: Learned Taste Log

> Append session-verified rules here in the format: `- **[Component/Class]:** [Strict rule]. *Why:* [Reason].`

- **Recording Visualizer:** Drive bar heights strictly from live `AnalyserNode` RMS/frequency buckets rather than CSS keyframe pulse animations. *Why:* Acoustic instrument honesty — users instantly verify whether their mic is actually picking up sound.
- **Countdown Bar:** Use GPU-composited `transform: scaleX()` instead of animating `width`. *Why:* Eliminates per-frame layout recalculations inside the narrow Side Panel during score review.
- **Acoustic Reward Chimes & Bursts:** Synthesize short (`160–380ms`) lowpass-filtered Web Audio chimes only for positive tiers (`>=60%`), never buzz on low scores, fade out within `25ms` on any audio action (`A`/`R`/`N`/`Space`), and gate particle/sheen micro-celebrations strictly once per `attemptToken` using GPU `transform`/`opacity` only. *Why:* Delivers progressive audio closure and combo momentum without competing with spoken reference audio or fatiguing high-frequency practice.
