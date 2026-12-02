# Window Size Logger (`resize-event`)

Demonstrates listening for the window `resize` event and updating `#height` and `#width` with `window.innerHeight` and `window.innerWidth`.

## Run and test

1. Start a local HTTP server from the repository root:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/resize-event/index.html` in your browser and press `Tab` to verify the **Skip to content** link appears with a visible focus outline, press `Enter` to move focus to `#main-content`, and resize the window to update `#height` and `#width`.

3. Run the automated Playwright regression check from the repository root:

   ```bash
   npm install
   npx playwright install chromium
   node tests/course/r55-t001.mjs
   ```
