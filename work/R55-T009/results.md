# R55-T009 Verification Record (`visual-viewport-api/index.html`)

## Inputs
- Target page: `visual-viewport-api/index.html`
- Source anchors: `#instructions`, `#output`, `#visual-info`, `#window-info`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t009.mjs`
- Contexts tested: `360x800` and `1280x800`, both with `reducedMotion: "reduce"`

## Baseline Behavior (Before Editing)
- **Expected:** `Tab` moves focus to a visible control with an outline >= 2px at both widths, `Enter` activates it, reduced-motion leaves all info/controls usable with 0 animations, and scrolling updates `#window-info`.
- **Actual:** `node tests/course/r55-t009.mjs` exited with code `1` (`AssertionError [ERR_ASSERTION]: Keyboard Tab must move focus to an interactive/focusable control at 360x800`). The baseline page had no focusable elements.
- **Note:** No CSS animations or transitions exist in the demo (`document.getAnimations().length === 0`).

## Changed Behavior (After Editing)
- **Changes made:** Added `<a href="#instructions" class="skip-link">Skip to instructions</a>` and `tabindex="-1"` on `#instructions` in `visual-viewport-api/index.html`; added `.skip-link` / `.skip-link:focus` (`outline: 3px solid #000`, positioned at `top: 10px; right: 10px` so it never overlaps `#output`) and `@media (prefers-reduced-motion: reduce)` guards in `visual-viewport-api/style.css`; added `visual-viewport-api/README.md`. Left `main.js` untouched.
- **Actual (`node tests/course/r55-t009.mjs`, exit code `0`):**
  - **360×800 (`reducedMotion: "reduce"`):** `runningAnimations: 0`, `.skip-link` focused on `Tab` (`outlineStyle: "solid"`, `outlineWidth: "3px"`, `rect: { x: 195.72, y: 10, width: 154.28, height: 30 }`), `Enter` focuses `#instructions`, `window.scrollTo(120, 80)` updates `#window-info` to `"Window scrollX: 120.00 scrollY: 80.00"`, `pageErrors: []`.
  - **1280×800 (`reducedMotion: "reduce"`):** `runningAnimations: 0`, `.skip-link` focused on `Tab` (`outlineStyle: "solid"`, `outlineWidth: "3px"`, `rect: { x: 1115.72, y: 10, width: 154.28, height: 30 }`), `Enter` focuses `#instructions`, `window.scrollTo(120, 80)` updates `#window-info`, `pageErrors: []`.
- **Screenshots:** `work/R55-T009/after-360x800.png`, `work/R55-T009/after-1280x800.png`
