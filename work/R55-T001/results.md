# R55-T001 Verification Record (`resize-event/index.html`)

## Inputs
- Target page: `resize-event/index.html`
- Source anchors: `#height`, `#width`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t001.mjs`
- Initial viewport: `800x600`, resized to `900x650`, then `720x540`

## Baseline Behavior (Before Editing)
- **Expected:** A skip-to-content link (`a.skip-link[href="#main-content"]`) and `#main-content` target exist, receive visible focus on `Tab`, activate on `Enter`, and preserve `#height`/`#width` resize updates.
- **Actual:** `node tests/course/r55-t001.mjs` exited with code `1` (`AssertionError [ERR_ASSERTION]: Skip-to-content link targeting #main-content must exist: 0 !== 1`). The original `resize-event/index.html` was a static demo with no focusable elements (`<p>` and `<span>` only).
- **Baseline screenshot:** `work/R55-T001/baseline-initial.png`

## Changed Behavior (After Editing)
- **Changes made:** Added `.skip-link` styles (off-screen until `:focus`, `outline: 3px solid currentColor`), `<a href="#main-content" class="skip-link">Skip to content</a>`, and `<main id="main-content" tabindex="-1">` in `resize-event/index.html`.
- **Actual (`node tests/course/r55-t001.mjs`, exit code `0`):**
  - Positive `tabindex` count: `0`
  - `.skip-link` before focus: off-screen (static visual layout preserved)
  - After `Tab`: `document.activeElement` is `<a class="skip-link" href="#main-content">Skip to content</a>`, visible at `{ x: 8, y: 8, width: 112.890625, height: 26 }` with `outlineStyle: "solid"`, `outlineWidth: "3px"`
  - After `Enter`: `window.location.hash === "#main-content"`, `document.activeElement.id === "main-content"`
  - After viewport resize to `900x650` and `720x540`: `#height` updated to `"540"` and `#width` updated to `"720"`, matching `window.innerHeight` and `window.innerWidth`
  - Page errors: `[]`
- **Screenshots:** `work/R55-T001/after-initial.png`, `work/R55-T001/after-focused.png`
