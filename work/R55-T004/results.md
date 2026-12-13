# R55-T004 Verification Record (`indexeddb-examples/idbindex/index.html`)

## Inputs
- Target page: `indexeddb-examples/idbindex/index.html`
- Source anchor: `table`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t004.mjs`
- External asset stubbed: `fonts.googleapis.com` CSS request fulfilled locally with `200 text/css`

## Baseline Behavior (Before Any Source Edits)
- **Expected:** Repeated initialization (`window.onload()` twice + page reload in the same context) and repeated column-header clicks (`Last name` twice) keep exactly 1 `<table>` and 10 `<tbody> <tr>` rows, trigger 1 display pass per action, and produce zero `pageerror`s.
- **Actual (`node tests/course/r55-t004.mjs`, exit code `0`):**
  - `firstInitState`: `tableCount: 1`, `rowCount: 10`, `firstId: "1"`
  - `secondInitState` (after calling `window.onload()` again): `tableCount: 1`, `rowCount: 10`, `firstId: "1"`
  - `reloadState` (after `page.reload()` in same context): `rowCount: 10`, `firstId: "1"`
  - `sortedLastNames` (after clicking `Last name` twice): 10 sorted rows (`Bagshot` .. `Umlaut`), `displayCompletedCount: 5` (1 per pass), `pageErrors: []`.
- **Conclusion:** Target behavior is already correct (`populateData()` uses `objectStore.put()`, `displayDataByKey()`/`displayDataByIndex()` clear `tbody.innerHTML = ""`, and header handlers use `.onclick` assignment). Per Issue #4 instructions, no source defect was manufactured; contributed the regression test and documentation instead.
- **Baseline screenshots:** `work/R55-T004/baseline-init-1.png`, `work/R55-T004/baseline-sorted-twice.png`

## Post-Documentation Verification
- Re-ran `node tests/course/r55-t004.mjs` after replacing `waitForTimeout(50)` with deterministic `waitForEvent("console", ...)` and adding `indexeddb-examples/README.md` instructions: exited with code `0`, `status: "PASS"`, `displayCompletedCount: 5`, `pageErrors: []`.
