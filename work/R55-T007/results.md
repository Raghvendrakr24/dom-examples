# R55-T007 Verification Record (`css-carousels/scroll-button-scroll-marker/index.html`)

## Inputs
- Target page: `css-carousels/scroll-button-scroll-marker/index.html`
- Source anchors: `a`, `button`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t007.mjs`
- Viewport: `1000x700`

## Baseline Behavior (Before Any Source Edits)
- **Expected:** `css-carousels/README.md` documents the entry point (`css-carousels/scroll-button-scroll-marker/index.html`) and setup command (`python3 -m http.server`), and the live page matches every walkthrough assertion (`CSS carousel demo 1`, `display: grid`, `overflow-x: scroll`, `height: 400px`, 4 `li` slides, `scrollWidth > clientWidth`, visible `a[href="#"]` and `button`, horizontal scroll to `Page 2`, zero `pageerror`s).
- **Actual (`node tests/course/r55-t007.mjs`, exit code `0`):**
  - `layoutObservation`: `headingText: "CSS carousel demo 1"`, `ulDisplay: "grid"`, `ulOverflowX: "scroll"`, `ulHeight: "400px"`, `slideCount: 4` (`Page 1`..`Page 4`), `scrollWidth: 3995 > clientWidth: 1000`, `initialScrollLeft: 0`.
  - `afterScroll`: clicking `Page 1` `button` and scrolling `ul` by `ul.clientWidth` advances `scrollLeft` to `998` and brings `Page 2` (`x: 20.390625`, `width: 960`, `right: 980.390625`, `a`, `button`) into the viewport.
  - `pageErrors: []`
- **Conclusion:** Target page already matches the walkthrough; kept source files under `css-carousels/scroll-button-scroll-marker/` untouched per Issue #7 instructions and contributed the executable walkthrough README and Playwright verification script.
- **Screenshots:** `work/R55-T007/baseline-page1.png`, `work/R55-T007/baseline-page2.png`
