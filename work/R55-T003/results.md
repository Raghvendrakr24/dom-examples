# R55-T003 Verification Record (`payment-request/recommend-payment-app.html`)

## Inputs
- Target page: `payment-request/recommend-payment-app.html`
- Source anchors: `#intro`, `#checkout-button`, `#success`, `#legacy`
- Local server: `python3 -m http.server <port> --bind 127.0.0.1`
- Automated check: `node tests/course/r55-t003.mjs`
- Hardware/browser API stubbed: `window.PaymentRequest` (modes: `abort`, `success`, and `undefined` in a second fresh context)

## Baseline Behavior (Before Editing)
- **Expected:** Clicking `#checkout-button` with an `AbortError` shows `#legacy`, and clicking a retry control after restoring the `PaymentRequest` fixture returns to `#intro` and completes `#success`.
- **Actual:** `node tests/course/r55-t003.mjs` exited with code `1` (`AssertionError [ERR_ASSERTION]: #legacy must include #retry-button to allow recovery: 0 !== 1`). `#legacy` had no retry/back control, leaving the user unable to recover without reloading.
- **Baseline screenshots:** `work/R55-T003/baseline-initial.png`, `work/R55-T003/baseline-fallback.png`

## Changed Behavior (After Editing)
- **Changes made:** Added `<button id="retry-button" type="button">Try again</button>` inside `#legacy`, extracted `showLegacyFallback()`, added a click handler on `#retry-button` to return to `#intro`, and chained `.catch(showLegacyFallback)` on `paymentResponse.complete('success')` in `payment-request/recommend-payment-app.html`.
- **Actual (`node tests/course/r55-t003.mjs`, exit code `0`):**
  - Initial state: `#intro` visible (`block`), `#success` and `#legacy` hidden (`none`).
  - Fallback state (`AbortError` & unsupported `PaymentRequest`): `#intro` hidden (`none`), `#legacy` visible (`block`) with readable fallback text.
  - Recovery (`#retry-button` click + `success` fixture): `#intro` restored, `#checkout-button` click shows `#success` (`block`) with `"Payment Request success. Demo complete. No payment has been taken."`.
  - Page errors: `[]`
- **Screenshots:** `work/R55-T003/after-initial.png`, `work/R55-T003/after-fallback.png`, `work/R55-T003/after-recovered.png`
