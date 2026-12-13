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

async function main() {
  const port = await getFreePort();
  const targetUrl = `http://127.0.0.1:${port}/execcommand/index.html`;
  const screenshotDir = process.env.R55_SCREENSHOT_DIR || "";
  const screenshotPrefix = process.env.R55_SCREENSHOT_PREFIX || "run";
  const payload = '<img src=x onerror="window.__xssExecuted = true">';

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
    context = await browser.newContext({
      viewport: { width: 1200, height: 800 },
    });

    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // Stub external CDN CSS/fonts/images locally for deterministic offline execution.
    await page.route("**/*", (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith(`http://127.0.0.1:${port}/`)) {
        return route.continue();
      }
      if (reqUrl.endsWith(".svg")) {
        return route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"></svg>',
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "text/css",
        body: "",
      });
    });

    await page.goto(targetUrl, { waitUntil: "load" });

    // Verify source anchors (a, img) and initial command buttons exist.
    const initialState = await page.evaluate(() => ({
      anchorCount: document.querySelectorAll("a").length,
      imgCount: document.querySelectorAll("img").length,
      buttonCount: document.querySelectorAll(".buttons button").length,
      insertTextSupported: document.queryCommandSupported("insertText"),
    }));
    assert.ok(initialState.anchorCount >= 1, "Expected source <a> anchors");
    assert.equal(initialState.imgCount, 1, "Expected 1 initial demo <img>");
    assert.ok(
      initialState.buttonCount > 0,
      "Expected command buttons to be generated"
    );
    assert.ok(
      initialState.insertTextSupported,
      "insertText command must be supported in Chromium"
    );

    // 1. Place caret in editable heading and insert the <img src=x onerror=...> payload via insertText.
    const editableHeading = page.locator('[contenteditable="true"] h3').first();
    await editableHeading.click();

    const dialogPromise = new Promise((resolve) => {
      page.once("dialog", async (dialog) => {
        await dialog.accept(payload);
        resolve(dialog.message());
      });
    });

    const insertTextButton = page.locator(".buttons button", {
      hasText: "insertText",
    });
    assert.equal(await insertTextButton.count(), 1);
    await insertTextButton.click();
    const promptMessage = await dialogPromise;
    assert.ok(
      promptMessage.includes("insertText"),
      `Expected insertText prompt, got ${promptMessage}`
    );

    // 2. Also type the payload directly into an editable paragraph to verify user text input stays text.
    const editableParagraph = page
      .locator('[contenteditable="true"] .col-md-4 p')
      .first();
    await editableParagraph.click();
    await page.keyboard.type(` ${payload}`);

    const afterInsert = await page.evaluate((expectedText) => {
      const h3Text =
        document.querySelector('[contenteditable="true"] h3')?.textContent ??
        "";
      const pText =
        document.querySelector('[contenteditable="true"] .col-md-4 p')
          ?.textContent ?? "";
      return {
        h3ContainsPayloadAsText: h3Text.includes(expectedText),
        pContainsPayloadAsText: pText.includes(expectedText),
        totalImgs: document.querySelectorAll("img").length,
        injectedImgs: document.querySelectorAll('img[src="x"]').length,
        xssExecuted: Boolean(window.__xssExecuted),
      };
    }, payload);

    assert.ok(
      afterInsert.h3ContainsPayloadAsText,
      "insertText payload must appear literally as text in editable heading"
    );
    assert.ok(
      afterInsert.pContainsPayloadAsText,
      "Typed payload must appear literally as text in editable paragraph"
    );
    assert.equal(
      afterInsert.totalImgs,
      1,
      "No extra <img> elements may be injected into the DOM"
    );
    assert.equal(
      afterInsert.injectedImgs,
      0,
      "Payload <img src=x ...> must not create an img element"
    );
    assert.equal(
      afterInsert.xssExecuted,
      false,
      "Payload onerror handler must never execute"
    );

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-text-safe.png`),
      });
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
          payload,
          initialState,
          afterInsert,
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
