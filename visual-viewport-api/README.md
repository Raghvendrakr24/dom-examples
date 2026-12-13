# Visual Viewport API Demo (`visual-viewport-api`)

Demonstrates reading `visualViewport.offsetLeft` / `offsetTop` and `window.scrollX` / `scrollY` on scroll and resize events.

This page uses no CSS animations or transitions (`prefers-reduced-motion: reduce` leaves all information and controls usable) and includes a `.skip-link` with a visible focus outline at both mobile (`360×800`) and desktop (`1280×800`) widths.

## Run and test

1. Start a local HTTP server from the repository root:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/visual-viewport-api/index.html` in a browser, press `Tab` to verify the **Skip to instructions** focus outline is visible, press `Enter` to focus `#instructions`, and scroll to see `#visual-info` and `#window-info` update.

3. Run the automated Playwright regression check from the repository root:

   ```bash
   npm install
   npx playwright install chromium
   node tests/course/r55-t009.mjs
   ```
