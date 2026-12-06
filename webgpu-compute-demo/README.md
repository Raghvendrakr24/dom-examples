# WebGPU Compute Demo (`webgpu-compute-demo`)

Demonstrates a WebGPU compute pipeline in [script.js](script.js) that computes a `Float32Array` on the GPU and logs it to the browser console.

## Run and test

1. Start a local HTTP server from the repository root:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/webgpu-compute-demo/index.html` in a browser and check the layout at **360×800** and **1280×800** in DevTools (confirming the `<main>` content region renders cleanly with no horizontal overflow). In a WebGPU-capable browser, open the **Console** tab to inspect the logged `Float32Array`.

3. Run the automated Playwright regression check from the repository root (stubs `navigator.gpu` so it runs without physical GPU hardware):

   ```bash
   npm install
   npx playwright install chromium
   node tests/course/r55-t002.mjs
   ```

