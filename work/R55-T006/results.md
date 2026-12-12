# R55-T006 Verification Record (`css-carousels/scroll-button-scroll-marker/index.html`)

## Inputs
- Target page: `css-carousels/scroll-button-scroll-marker/index.html`
- Source anchors: `a`, `button`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t006.mjs`
- Contexts tested:
  1. Feature-present Chromium 159 (`CSS.supports("selector(::scroll-button(*))") === true`, `CSS.supports("selector(::scroll-marker)") === true`)
  2. Feature-absent stub (`CSS.supports` stubbed to return `false` for `::scroll-button`, `::scroll-marker`, and `scroll-marker-group`)

## Baseline Behavior (Before Editing)
- **Expected:** Page checks CSS carousel feature support (`@supports` + `CSS.supports`), hides fallback notice when supported, and displays a readable `.carousel-fallback` notice when unsupported.
- **Actual:** `node tests/course/r55-t006.mjs` exited with code `1` (`AssertionError [ERR_ASSERTION]: Page must include a .carousel-fallback notice element`). `styles.css` applied `::scroll-button(*)` and `::scroll-marker` unconditionally without `@supports` or a fallback notice.
- **Baseline screenshot:** `work/R55-T006/baseline-supported.png`

## Changed Behavior (After Editing)
- **Changes made:** Added `.carousel-fallback` notice (`role="status"`) and explicit `CSS.supports` detection (`data-carousel-support`) in `css-carousels/scroll-button-scroll-marker/index.html`, wrapped carousel button/marker styles in `@supports selector(::scroll-button(*)) and selector(::scroll-marker)` in `styles.css` (hiding `.carousel-fallback` when supported and showing it when unsupported), and added `css-carousels/README.md`.
- **Actual (`node tests/course/r55-t006.mjs`, exit code `0`):**
  - Feature-present: `fallbackDisplay: "none"`, 4 `<li>` pages, 4 `<a>` links, 4 `<button>` controls, `scrollWidth: 3995 > clientWidth: 1000`, `afterScrollLeft: 998`, `pageErrors: []`.
  - Feature-absent (stubbed): `data-carousel-support="unsupported"`, `fallbackDisplay: "block"`, `fallbackVisibility: "visible"`, readable fallback text explaining missing `::scroll-button()` / `::scroll-marker` support, `ulScrollable: true`, `<a>` and `<button>` still usable, `pageErrors: []`.
- **Screenshots:** `work/R55-T006/after-supported.png`, `work/R55-T006/after-unsupported.png`
