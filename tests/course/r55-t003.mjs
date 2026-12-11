import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(address.port);
      });
    });
  });
}

async function waitForServerReady(url, serverProc, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (serverProc.exitCode !== null) {
      throw new Error(
        `Local server exited early with code ${serverProc.exitCode}`
      );
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server not listening yet; retry until timeout.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for server readiness at ${url}`);
}

async function stopServer(serverProc) {
  if (!serverProc || serverProc.exitCode !== null) return;
  serverProc.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (serverProc.exitCode === null) {
        serverProc.kill("SIGKILL");
      }
      resolve();
    }, 3000);
    serverProc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function installPaymentRequestFixture() {
  window.__paymentFixtureMode = "abort";

  class StubPaymentRequest {
    constructor(methodData, details) {
      this.methodData = methodData;
      this.details = details;
    }

    async show() {
      if (window.__paymentFixtureMode === "abort") {
        throw new DOMException("User cancelled payment", "AbortError");
      }
      if (window.__paymentFixtureMode === "not_supported") {
        throw new DOMException(
          "Payment method not supported",
          "NotSupportedError"
        );
      }
      return {
        methodName: this.methodData?.[0]?.supportedMethods ?? "stub",
        complete: async () => {},
      };
    }
  }

  Object.defineProperty(window, "PaymentRequest", {
    configurable: true,
    writable: true,
    value: StubPaymentRequest,
  });
}

async function main() {
  const port = await getFreePort();
  const targetUrl = `http://127.0.0.1:${port}/payment-request/recommend-payment-app.html`;
  const screenshotDir = process.env.R55_SCREENSHOT_DIR || "";
  const screenshotPrefix = process.env.R55_SCREENSHOT_PREFIX || "run";

  const serverProc = spawn(
    "python3",
    ["-m", "http.server", String(port), "--bind", "127.0.0.1"],
    {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let serverLogs = "";
  serverProc.stderr.on("data", (chunk) => {
    serverLogs += chunk.toString();
  });

  let browser;
  let context;

  try {
    await waitForServerReady(targetUrl, serverProc);
    browser = await chromium.launch({ headless: true });

    // Context 1: Exercise error/fallback state (#legacy) -> retry recovery -> success (#success).
    context = await browser.newContext({
      viewport: { width: 800, height: 600 },
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.addInitScript(installPaymentRequestFixture);
    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });

    const initialDisplay = await page.evaluate(() => ({
      intro: window.getComputedStyle(document.querySelector("#intro")).display,
      success: window.getComputedStyle(document.querySelector("#success"))
        .display,
      legacy: window.getComputedStyle(document.querySelector("#legacy")).display,
      checkoutVisible: Boolean(
        document.querySelector("#checkout-button")?.offsetParent
      ),
    }));
    assert.notEqual(initialDisplay.intro, "none", "#intro must start visible");
    assert.equal(initialDisplay.success, "none", "#success must start hidden");
    assert.equal(initialDisplay.legacy, "none", "#legacy must start hidden");
    assert.ok(initialDisplay.checkoutVisible, "#checkout-button must be visible");

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-initial.png`),
      });
    }

    // Trigger AbortError so #legacy fallback displays.
    await page.click("#checkout-button");
    await page.waitForFunction(
      () =>
        window.getComputedStyle(document.querySelector("#legacy")).display ===
        "block"
    );

    const legacyDisplay = await page.evaluate(() => ({
      intro: window.getComputedStyle(document.querySelector("#intro")).display,
      legacy: window.getComputedStyle(document.querySelector("#legacy")).display,
      legacyText: document.querySelector("#legacy")?.textContent?.trim(),
    }));
    assert.equal(legacyDisplay.intro, "none", "#intro should hide on fallback");
    assert.equal(legacyDisplay.legacy, "block", "#legacy should be visible");
    assert.ok(
      legacyDisplay.legacyText &&
        legacyDisplay.legacyText.includes("unsupported or was cancelled"),
      "Fallback message must be readable"
    );

    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-fallback.png`),
      });
    }

    // Verify recovery from #legacy after restoring the PaymentRequest fixture.
    const retryButton = page.locator("#retry-button");
    assert.equal(
      await retryButton.count(),
      1,
      "#legacy must include #retry-button to allow recovery"
    );
    await page.evaluate(() => {
      window.__paymentFixtureMode = "success";
    });
    await retryButton.click();

    await page.waitForFunction(
      () =>
        window.getComputedStyle(document.querySelector("#intro")).display !==
          "none" &&
        window.getComputedStyle(document.querySelector("#legacy")).display ===
          "none"
    );

    await page.click("#checkout-button");
    await page.waitForFunction(
      () =>
        window.getComputedStyle(document.querySelector("#success")).display ===
        "block"
    );

    const successDisplay = await page.evaluate(() => ({
      intro: window.getComputedStyle(document.querySelector("#intro")).display,
      success: window.getComputedStyle(document.querySelector("#success"))
        .display,
      legacy: window.getComputedStyle(document.querySelector("#legacy")).display,
      successText: document.querySelector("#success")?.textContent?.trim(),
    }));
    assert.equal(successDisplay.intro, "none");
    assert.equal(successDisplay.legacy, "none");
    assert.equal(successDisplay.success, "block");
    assert.ok(
      successDisplay.successText?.includes("Payment Request success"),
      "Success message must render after recovery"
    );

    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-recovered.png`),
      });
    }

    // Context 2: Verify unsupported browser (no PaymentRequest) and NOT_SUPPORTED_ERR redirect stub.
    const unsupportedCtx = await browser.newContext();
    try {
      const unsupportedPage = await unsupportedCtx.newPage();
      unsupportedPage.on("pageerror", (err) => pageErrors.push(err.message));
      await unsupportedPage.addInitScript(() => {
        Object.defineProperty(window, "PaymentRequest", {
          configurable: true,
          value: undefined,
        });
      });
      await unsupportedPage.goto(targetUrl, { waitUntil: "domcontentloaded" });
      await unsupportedPage.click("#checkout-button");
      await unsupportedPage.waitForFunction(
        () =>
          window.getComputedStyle(document.querySelector("#legacy")).display ===
          "block"
      );
    } finally {
      await unsupportedCtx.close();
    }

    assert.deepEqual(
      pageErrors,
      [],
      `Unexpected page errors: ${pageErrors.join("; ")}`
    );

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          url: targetUrl,
          initialDisplay,
          legacyDisplay,
          successDisplay,
          pageErrors,
        },
        null,
        2
      )
    );
  } catch (err) {
    if (serverLogs) {
      console.error("Server stderr:\n", serverLogs);
    }
    throw err;
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
    await stopServer(serverProc);
  }
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exitCode = 1;
});
