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
# CSS Carousels Walkthrough (`css-carousels`)

Demonstrates a horizontal CSS scroll-snap carousel using `::scroll-button()`, `::scroll-marker`, and `::scroll-marker-group`.

## Entry point and setup

- **Entry point:** `css-carousels/scroll-button-scroll-marker/index.html`
- **Setup command (from repository root):**

  ```bash
  python3 -m http.server 8000
  ```

- **Open in browser:** `http://localhost:8000/css-carousels/scroll-button-scroll-marker/index.html`

## Walkthrough and expected observations

1. **Initial layout (`h1`, `ul`, `ul > li`):**
   - `h1` displays `CSS carousel demo 1`.
   - `ul` uses CSS Grid (`display: grid`, `overflow-x: scroll`, `height: 400px`) with 4 `li` slides (`Page 1` through `Page 4`), so `ul.scrollWidth > ul.clientWidth`.
2. **Slide controls (`a`, `button`):**
   - Each `li` contains `a[href="#"]` (`A demo link`) and `button` (`Press me`), both visible and interactive on the active slide.
3. **Horizontal navigation:**
   - Clicking `Page 1`'s `button` triggers no page errors, and scrolling `ul` horizontally by `ul.clientWidth` advances `ul.scrollLeft > 0` to bring `Page 2` (`h2`, `a`, and `button`) into the viewport.

## Automated check

```bash
npm install
npx playwright install chromium
node tests/course/r55-t007.mjs
```
