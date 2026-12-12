# WebGPU Compute Demo (`webgpu-compute-demo`)

Demonstrates a WebGPU compute pipeline in [script.js](script.js) that computes a `Float32Array` on the GPU and logs it to the browser console.

## Run and test

1. Start a local HTTP server from the repository root:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/webgpu-compute-demo/index.html` in a browser and check the layout at **360×800** and **1280×800** in DevTools (confirming the `<main>` content region renders cleanly with no horizontal overflow). In a WebGPU-capable browser, open the **Console** tab to inspect the logged `Float32Array`.

3. Install the declared Playwright devDependency from the repository root and run the automated regression check (which stubs `navigator.gpu` and also verifies a negative check against a copy missing the viewport meta tag):

   ```bash
   npm install
   npx playwright install chromium
   npm run test:r55-t002
   ```

   You can also invoke the test script directly with `node tests/course/r55-t002.mjs`.
