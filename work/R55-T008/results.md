# R55-T008 Verification Record (`execcommand/index.html`)

## Inputs
- Target page: `execcommand/index.html`
- Source anchors: `a`, `img`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t008.mjs`
- Test payload: `<img src=x onerror="window.__xssExecuted = true">`
- External CDN CSS/SVG assets stubbed locally via `page.route`

## Baseline Behavior (Before Any Source Edits)
- **Expected:** Inserting `<img src=x onerror="window.__xssExecuted = true">` via `insertText` or typing into `contenteditable="true"` renders it as literal text, creates no new `<img>` element (`totalImgs === 1`), executes no `onerror` handler (`xssExecuted === false`), and produces zero `pageerror`s.
- **Actual (`node tests/course/r55-t008.mjs`, exit code `0`):**
  - `initialState`: `anchorCount: 3`, `imgCount: 1`, `buttonCount: 48`, `insertTextSupported: true`
  - `afterInsert`: `h3ContainsPayloadAsText: true`, `pContainsPayloadAsText: true`, `totalImgs: 1`, `injectedImgs: 0`, `xssExecuted: false`
  - `pageErrors: []`
- **Conclusion:** Plain-text rendering via `insertText` and `contenteditable` typing is already safe; `insertHTML` remains the explicit separate rich-HTML command. Kept `execcommand/index.html`, `script.js`, and `style.css` untouched per Issue #8 instructions and contributed the regression test and README contract.
- **Screenshot:** `work/R55-T008/baseline-text-safe.png`
