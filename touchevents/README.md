Examples:
* [Multi-touch interaction](http://mdn.github.io/dom-examples/touchevents/Multi-touch_interaction.html). This example demonstrates basic multi-touch using touch events, thus it requires the browser to  support the [Touch Events standard](https://w3c.github.io/touch-events/). This example is used in [MDN's Multi-touch interaction Guide](https://developer.mozilla.org/en-US/docs/Web/API/Touch_events/Multi-touch_interaction).

## Run and test

1. Start a local HTTP server from the repository root:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/touchevents/Multi-touch_interaction.html` in a touch-capable browser (or DevTools touch emulation) and test single/multi-touch gestures on `#target1`–`#target4`, **Start/Stop event logging**, and **Clear the log**.

3. Run the automated Playwright regression checks from the repository root:

   ```bash
   npm install
   npx playwright install chromium
   node tests/course/r55-t005.mjs
   node tests/course/r55-t010.mjs
   ```

   (`r55-t005.mjs` checks deterministic two-context behavior; `r55-t010.mjs` verifies `#target1`–`#target4` touch states and proves a temporary `ontouchstart` mutation fails non-zero.)
