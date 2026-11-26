# Sahayata design

The design authority for the frontend. Every visual decision should trace back here.

## What was wrong with v1

1. **The front door was a permission screen.** Before seeing anything, a citizen had to pick
   between three role cards. Nobody comes to a civic app to choose a role; they come
   because something near them is broken.
2. **It pretended to be the government.** "Brihanmumbai Municipal Corporation &
   Government of Maharashtra — Official Access Portal" in the header. Sahayata is not an
   official BMC service. Trust has to be earned honestly.
3. **Generic dashboard vocabulary everywhere.** Coloured badge pills on every card, icon
   tiles, "AI 96.4% confidence", "Anti-Deadlock Engine", confetti on submit. It read as a
   template, and the numbers were invented.
4. **Flat hierarchy.** Every card had the same weight: same radius, same border, same
   12px badge. Nothing told the eye what mattered: the map, the photo, the status.
5. **One layout for two very different jobs.** A citizen on a phone reporting a pothole and
   an officer clearing 80 complaints at a desk got the same card grid.

## Direction: two surfaces, one system

**Citizen surface: calm, editorial, photo-and-map first.** Mobile is the primary
device. The map is the home page. Photos are large and uncropped where they are evidence.
Headlines are set in a serif, like a local newspaper reporting on your street. One primary
action per screen.

**Staff console: a dense, quiet work tool.** Desktop first. A sortable queue with the
priority score as the leading column, a detail panel that never navigates away, and
keyboard movement (j/k, Enter, Esc). Colour is reserved for status and urgency.

Both share the tokens below, so a status means the same colour everywhere.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#14201F` | body text |
| `ink-2` | `#4A5654` | secondary text |
| `ink-3` | `#7C8785` | captions, placeholders |
| `paper` | `#FAF8F4` | citizen background (warm off-white) |
| `canvas` | `#F4F5F4` | console background |
| `surface` | `#FFFFFF` | cards, panels |
| `line` | `#E3E1DB` | hairlines |
| `teal` | `#0E5E63` | brand, primary actions (from the logo) |
| `teal-ink` | `#0A4448` | pressed / hover |
| `saffron` | `#E8771E` | the single citizen call to action: "Report a problem" |

Status colours (text on a 10% tint, never a solid pill):

| Status | Colour |
| --- | --- |
| open | `#B45309` amber |
| assigned, in_progress | `#1D4ED8` blue |
| resolved (awaiting verification) | `#A21CAF` magenta (violet failed the colour-blind check against blue) |
| verified | `#15803D` green |
| reopened | `#C2410C` orange-red |
| rejected | `#6B7280` grey |

Priority uses a single ramp from `line` to `#B91C1C`; the number is always shown next to
the bar, because colour alone is not accessible.

## Type

- **Fraunces** (serif, optical sizes): citizen headlines and issue titles on public
  pages. Never in the console.
- **Inter** (variable): all UI text. Tabular numerals for every number in tables and stats.
- Scale (rem): 0.75 / 0.8125 / 0.875 / 1 / 1.125 / 1.375 / 1.75 / 2.25 / 3.
- Console body is 13px (0.8125rem); citizen body is 16px. Line length max 68ch.

## Space, shape and depth

- 4px base grid. Console row height 44px; citizen touch targets at least 48px.
- Radius: 6px controls, 10px cards, 16px sheets and photos. No fully rounded pills except
  avatar circles.
- Shadows only for things that float (sheets, popovers, the report button). Cards are
  separated by hairlines, not shadows.

## Motion

- 150ms ease-out for hover and press, 240ms for sheets and panels. Respect
  `prefers-reduced-motion`.
- Status changes animate once (the timeline step fills); nothing loops, blinks or pulses.

## Banned

Status pills with dots, "LIVE" badges, blinking indicators, confetti, gradient text,
glassmorphism, emoji in UI copy, icon-in-a-tinted-square tiles, fabricated numbers or AI
confidences, and any wording that suggests Sahayata is an official government service.

## Copy

Plain, specific, second person. "Your report joined 3 others about this pothole." instead of
"Grievance successfully registered in the system." Numbers are real or absent.
