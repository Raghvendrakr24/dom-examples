# CSS Carousels (`css-carousels`)

Demonstrates CSS Carousel pseudo-elements (`::scroll-button()`, `::scroll-marker`, and `::scroll-marker-group`) with a `@supports` / `CSS.supports` fallback notice when unsupported.

## Run and test

1. Start a local HTTP server from the repository root:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/css-carousels/scroll-button-scroll-marker/index.html` in a browser. In browsers supporting `::scroll-button()` and `::scroll-marker`, the fallback banner stays hidden and the carousel scroll buttons/markers appear; in unsupported browsers, `.carousel-fallback` displays while horizontal scrolling and page `<a>` / `<button>` controls remain usable.

3. Run the automated Playwright regression check from the repository root:

   ```bash
   npm install
   npx playwright install chromium
   node tests/course/r55-t006.mjs
   ```
