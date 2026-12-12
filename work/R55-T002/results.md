# R55-T002 Verification Record (`webgpu-compute-demo/index.html`)

## Inputs
- Target page: `webgpu-compute-demo/index.html`
- Source anchors: main rendered content region (`<main>` / `<h1>WebGPU data</h1>`)
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `npm run test:r55-t002` (`node tests/course/r55-t002.mjs`)
- Viewports tested: `360x800` and `1280x800`
- Hardware dependency stubbed: `navigator.gpu`, `GPUBufferUsage`, `GPUShaderStage`, `GPUMapMode` via `page.addInitScript`

## Baseline Behavior (Before Editing)
- **Expected:** Page includes `<meta name="viewport" content="width=device-width, initial-scale=1.0">`, renders content inside `<main>`, logs stubbed WebGPU `Float32Array` output with zero page/console errors, and has no horizontal overflow or clipped content at `360x800` and `1280x800`.
- **Actual:** `node tests/course/r55-t002.mjs` exited with code `1` (`AssertionError [ERR_ASSERTION]: Missing width=device-width viewport meta tag (got null)`). The baseline HTML also lacked a `<main>` landmark and responsive box-sizing/overflow CSS.
- **Baseline screenshot:** `work/R55-T002/baseline-360x800.png`

## Changed Behavior (After Editing)
- **Changes made:** Added `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`, responsive `<style>` rules (`box-sizing: border-box`, `body { margin: 0; padding: 1rem; }`, `main { max-width: 100%; overflow-wrap: anywhere; }`), and `<main>` wrapping `<h1>WebGPU data</h1>` in `webgpu-compute-demo/index.html`. Left `webgpu-compute-demo/script.js` untouched. Updated `package.json` (pinned `"playwright": "1.65.2"` and added `"test:r55-t002"`), `package-lock.json`, and `webgpu-compute-demo/README.md` to match. Replaced the fixed `150ms` delay in `tests/course/r55-t002.mjs` with `page.waitForEvent("console", ...)` and added an automated negative check against a temporary copy without `<meta name="viewport">`.
- **Actual (`npm run test:r55-t002`, exit code `0`):**
  - **360×800:** `viewportMetaContent: "width=device-width, initial-scale=1.0"`, `docScrollWidth: 360 === innerWidth: 360`, `bodyScrollWidth: 360`, `mainRect: { x: 16, y: 37.4375, width: 328, height: 37, right: 344, bottom: 74.4375 }`, `h1Text: "WebGPU data"`, `h1InMain: true`, `h1Visible: true`.
  - **1280×800:** `viewportMetaContent: "width=device-width, initial-scale=1.0"`, `docScrollWidth: 1280 === innerWidth: 1280`, `bodyScrollWidth: 1280`, `mainRect: { x: 16, y: 37.4375, width: 1248, height: 37, right: 1264, bottom: 74.4375 }`, `h1Text: "WebGPU data"`, `h1InMain: true`, `h1Visible: true`.
  - Stubbed WebGPU compute `Float32Array` log observed via `waitForEvent("console")` at both widths; `pageErrors: []`, `consoleErrors: []`.
  - **Negative check (`runNegativeCheck`):** Running the script against a temporary HTTP-served copy of `webgpu-compute-demo/index.html` with `<meta name="viewport">` stripped exited with code `1` and matched `Missing width=device-width viewport meta tag`.
- **Screenshots:** `work/R55-T002/after-360x800.png`, `work/R55-T002/after-1280x800.png`
