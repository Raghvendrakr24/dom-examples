# R55-T010 Verification Record (`touchevents/Multi-touch_interaction.html`)

## Inputs
- Target page: `touchevents/Multi-touch_interaction.html`
- Source anchors: `#target1`, `#target2`, `#target3`, `#target4`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t010.mjs`
- Touch context: Chromium `hasTouch: true`, viewport `800x600`

## Baseline & Mutation Verification
- **Correct page (`touchevents/Multi-touch_interaction.html`):**
  - `#target1` single `touchstart`: `background === "yellow"` (`rgb(255, 255, 0)`)
  - `#target2` two-touch `touchstart`: `background === "pink"`
  - `#target3` three-touch `touchstart` + `touchmove`: `background === "lightblue"`, `outline` includes `"dashed"`
  - `#target4` two-finger pinch `touchmove`: `background === "green"`
  - `touchend` on all 4 targets: resets to `background: "white"`, `outline: "1px solid black"`
  - `pageErrors: []`
- **Deliberate temporary fixture mutation (`runDeliberateMutationCheck`):**
  - Copied `touchevents/Multi-touch_interaction.html` to a temporary directory and commented out `el.ontouchstart = start_handler;`.
  - Child run `node tests/course/r55-t010.mjs --target-url <mutatedUrl> --skip-mutation` exited with code **`1`** and failed on `Expected #target1 background to become 'yellow' on single touchstart`.
  - Temporary fixture directory removed in `finally`; the final `touchevents/Multi-touch_interaction.html` contains zero mutations.
- **Screenshot:** `work/R55-T010/baseline-active.png`
