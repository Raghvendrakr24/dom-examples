# `execCommand` Demo (`execcommand`)

Demonstrates browser support for `document.execCommand()` actions on `contenteditable="true"` regions.

## Text vs. HTML contract

- **Plain-text insertion (`insertText` and direct typing in `contenteditable`):** Fixture/user strings containing markup such as `<img src=x onerror=...>` are rendered strictly as text without creating DOM elements or executing inline handlers.
- **Explicit rich-HTML contract (`insertHTML`):** Only the separate `insertHTML` command parses a supplied string as HTML at the current selection.

## Run and test

1. Start a local HTTP server from the repository root:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/execcommand/index.html`, place the cursor inside the editable text, click **insertText**, enter `<img src=x onerror="window.__xssExecuted = true">`, and verify it appears as literal text.

3. Run the automated Playwright regression check from the repository root (stubs external CDN stylesheets/SVG locally):

   ```bash
   npm install
   npx playwright install chromium
   node tests/course/r55-t008.mjs
   ```
