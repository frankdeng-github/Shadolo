# DESIGN.md — Shadolo Q-Bounce Healing UI & Interaction Contract

> Single source of truth for **Shadolo** (`360px–420px` Chrome Side Panel, Guide, Mic Setup, and In-Page Selection Pill).

---

## Part A: Visual System (Q-Bounce Healing Studio)

### 1. Atmosphere & Product Intent
- **Product:** **Shadolo** — A warm, approachable, mobile-App-grade Chrome Side Panel extension (`360px–420px`) that lowers the psychological barrier of shadowing practice across YouTube, Netflix, and web articles.
- **Design Mantra:** **阅读区克制，操控区 Q 弹 (Quiet Reading Stage, Bouncy Tactile Control Deck).**
- **Reference Calibration:**
  - **Layout & Hierarchy (Trancy + Apple Music Lyrics):** Generous breathing room, pure-white rounded sentence cards over a soft tinted canvas, focal sentence lifted and framed while non-active lines recede to `opacity: 0.55`.
  - **Tactile & Emotional Delight (Duolingo + Speak):** 3D physical jelly press buttons (`box-shadow: 0 4px 0 <shade>` → `:active` sink), soft 5-bar bouncing voice waves + breathing halo during recording, and butter-yellow daily streak flame & tiered positive rewards.
  - **Iconography:** `@phosphor-icons/react` in **Duotone** style (`<IconContext.Provider value={{ weight: 'duotone' }}>`) across all surfaces.

### 2. Dual Healing Palettes (Switchable in Settings, Both With Dark Mode)

#### Scheme A (Default): 奶油薄荷风 (Cream Mint — `data-palette="mint"`)
| Token | Light | Dark | Functional Role |
| --- | --- | --- | --- |
| `--bg-canvas` | `#F7F9F8` | `#0F1717` | Soft mint-tinted Side Panel canvas |
| `--bg-surface` | `#FFFFFF` | `#172323` | Pure-white sentence cards, floating dock, popovers |
| `--bg-subtle` | `#EBF2F0` | `#203030` | Pill tracks, inline audio wells, secondary badges |
| `--accent-primary` | `#2EC4B6` | `#34D1C2` | Primary 3D jelly CTA, active card frame, progress bar |
| `--accent-primary-shade` | `#209C90` | `#1D9489` | 3D jelly button bottom thickness shadow |
| `--accent-primary-ink` | `#158076` | `#5EEAD4` | High-contrast small text / active pill label |
| `--accent-highlight` | `#FFB703` | `#FFC940` | Daily flame, starred sentences, positive rewards, Next CTA |
| `--accent-record` | `#FF6B6B` | `#FF7B7B` | Soft coral recording button, 5-bar voice wave, user track |
| `--text-primary` / `--text-secondary` | `#1E293B` / `#64748B` | `#F1F5F4` / `#9BB0AE` | Primary reading ink & secondary metadata |

#### Scheme B (Switchable): 暖阳杏桃风 (Warm Apricot — `data-palette="apricot"`)
| Token | Light | Dark | Functional Role |
| --- | --- | --- | --- |
| `--bg-canvas` | `#FAF8F5` | `#171412` | Warm oat-cream canvas |
| `--bg-surface` | `#FFFFFF` | `#231E1B` | Pure-white sentence cards & floating dock |
| `--bg-subtle` | `#F3ECE3` | `#302824` | Pill tracks & soft wells |
| `--accent-primary` | `#FF7A59` | `#FF8769` | Primary 3D jelly CTA, active card frame, progress bar |
| `--accent-primary-shade` | `#D95B3B` | `#CC5235` | 3D jelly button bottom thickness shadow |
| `--accent-primary-ink` | `#C84B2C` | `#FFA58E` | High-contrast active label on light/dark soft fill |
| `--accent-record` | `#4CC9F0` | `#5CD2F5` | Sky-blue Speak-inspired recording wave, halo & user track |
| `--accent-highlight` | `#FFB703` | `#FFC940` | Daily flame, stars & rewards |
| `--text-primary` / `--text-secondary` | `#2D2A26` / `#78716C` | `#F7F3EE` / `#B5ABA2` | Warm espresso ink & secondary copy |

### 3. Typography
- **UI & Reading Font:** `'Plus Jakarta Sans', 'Nunito', 'PingFang SC', 'Hiragino Maru Gothic ProN', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif`
- **Numeric Rhythm:** Use `font-variant-numeric: tabular-nums` (`.font-mono-tabular`) for counters, scores, timestamps, and speeds; reserve monospace (`.font-code`) strictly for API URLs/keys and `<kbd>` keycaps.
- **No ALL-CAPS Eyebrows:** Section headers use friendly sentence-case / Chinese titles paired with a Phosphor Duotone icon.

### 4. Three-Zone Side Panel Anatomy (`360px–420px`)
1. **Top Lightweight Status Bar (`52px`):**
   - Left: Rounded capsule progress bar (`3 / 15 句`, clicking opens Queue) during active practice; soft squircle Shadolo badge when idle or browsing Queue/Vault.
   - Center: Compact 3-pill switcher (`练习` / `队列` / `词本`).
   - Right: Micro-animated **Daily Shadowing Flame** (local daily count + streak tooltip) and a single rounded **Gear** button (with subtle amber dot when mic setup is needed).
2. **Middle Unified Lyric Focus Stream (`LyricFocusStream`):**
   - Single smooth-scrolling card stream over `--bg-canvas` with a quiet floating source/voice meta strip above.
   - Non-active cards: `rounded-2xl`, pure white, `opacity: 0.55` (clickable to jump).
   - Active focal card: `rounded-[18px]`, `2px` primary accent border, soft tinted elevation glow, Bookmark star in top-right, clickable word bubbles (`WordBubblePopover`) in BOTH normal practice and scored compare states, plus an inline soft-well drawer (`WaveformAndTranscriptDeck`) showing source waveform, 5-bar soft recording soundwave + live ASR, or tiered score badge + A/B compare waveforms.
3. **Bottom Floating Q-Bounce Control Deck (`PracticeTransportDock`):**
   - Floating `rounded-[22px]` capsule pod (`q-dock`) with elevated shadow.
   - Upper row: Compact rounded pills (`复述/同步`, `0.85x`, `1x/2x/∞`, `盲听`, `自动`) tinted with low-saturation primary fill when active.
   - Lower row: `重听 R` (`.q-button-soft`), oversized central 3D Jelly Hero button (`.q-button` → `.q-button-record` with 5-bar `SoftSoundWave` + `.q-record-halo` breathing ring while recording), `对比 A`, and `下句 N` (elevates to Butter Yellow `.q-button-highlight` after scoring).
4. **In-Page Floating Trigger Pill (`src/content/selection-pill.ts`):**
   - Cream Mint 3D jelly pill (`#2EC4B6` + `0 3px 0 #209C90`) built with Trusted-Types-safe DOM APIs (`zero innerHTML`), rising `8px` above text selection.

---

## Part B: Tactile Physics & Motion Rules

- **UI Primitives:** All popovers, tooltips, dialogs, selects, radio groups, switches use **Radix UI** (`@radix-ui/react-*`); toasts use **Sonner**.
- **3D Jelly Press Curve:** `--ease-jelly: cubic-bezier(0.34, 1.56, 0.64, 1)` for `120ms` physical hover lift (`-1px`) and `:active` sink (`translateY(3px)` + collapsed bottom lip).
- **Keyboard-Initiated Zero-Latency:** Keyboard shortcuts (`Space`, `Shift+Space`, `R`, `A`, `B`, `N`) trigger state changes immediately without transition gating.
- **Composited Properties Only:** Animate `transform` and `opacity` only (`scaleX` for progress/countdown bars, `scaleY` for 5-bar live voice waves, `transform + opacity` for recording halo and reward bursts). Never `transition: all`.
- **Honest Live Audio Wave:** The 5-bar `SoftSoundWave` blends subtle organic idle motion with real Web Audio `AnalyserNode` RMS amplitude so users always confirm live mic pickup.
- **Pointer & Reduced-Motion Discipline:** Gate hover lifts behind `@media (hover: hover) and (pointer: fine)` and disable transform motion, breathing halos, and bursts under `@media (prefers-reduced-motion: reduce)`.

---

## Part C: Learned Taste Log

- **Primary Contrast on Vivid Jelly Colors:** Use `#2EC4B6` / `#FF7A59` for solid button fills, active card borders, and progress bars, and pair with deeper `--accent-primary-ink` (`#158076` / `#C84B2C`) for small text on translucent tinted pills. *Why:* Keeps the vivid healing aesthetic while preserving effortless readability on both light and dark canvases.
- **Unified Lyric Card Stream:** Merge context script rows and the active practice card into one Apple Music-style vertical stream instead of duplicating the active sentence in two containers. *Why:* Eliminates eye-jumping and vertical clutter inside `360px–420px` Chrome Side Panels.
- **Acoustic Reward Chimes & Bursts:** Keep short (`160–380ms`) Web Audio chimes and one-shot GPU confetti particles strictly gated per `attemptToken`, fading out within `25ms` on any new audio action. *Why:* Reinforces positive momentum without competing with spoken reference audio.
