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
  const targetUrl = `http://127.0.0.1:${port}/indexeddb-examples/idbindex/index.html`;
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
    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });

    const page = await context.newPage();
    const pageErrors = [];
    let displayCompletedCount = 0;

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.text() === "Entries all displayed.") {
        displayCompletedCount += 1;
      }
    });

    // Stub external Google Fonts request so tests run deterministically offline.
    await page.route("https://fonts.googleapis.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/css", body: "" })
    );
    await page.route("http://fonts.googleapis.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/css", body: "" })
    );

    const waitForNextDisplay = async (triggerFn) => {
      const targetCount = displayCompletedCount + 1;
      const doneLog = page.waitForEvent("console", {
        predicate: (msg) => msg.text() === "Entries all displayed.",
        timeout: 5000,
      });
      await triggerFn();
      await doneLog;
      await page.waitForFunction(
        () => document.querySelectorAll("table tbody tr").length === 10
      );
      assert.equal(
        displayCompletedCount,
        targetCount,
        `Expected exactly 1 display pass (total ${targetCount}), got ${displayCompletedCount}`
      );
    };

    // 1. Initial load & populate.
    await waitForNextDisplay(() =>
      page.goto(targetUrl, { waitUntil: "load" })
    );

    const firstInitState = await page.evaluate(() => ({
      tableCount: document.querySelectorAll("table").length,
      rowCount: document.querySelectorAll("table tbody tr").length,
      firstId: document.querySelector("table tbody tr td")?.textContent?.trim(),
    }));
    assert.equal(firstInitState.tableCount, 1);
    assert.equal(firstInitState.rowCount, 10);
    assert.equal(firstInitState.firstId, "1");

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-init-1.png`),
      });
    }

    // 2. Repeat initialization via window.onload() in the same document.
    await waitForNextDisplay(() =>
      page.evaluate(() => {
        window.onload();
      })
    );

    const secondInitState = await page.evaluate(() => ({
      tableCount: document.querySelectorAll("table").length,
      rowCount: document.querySelectorAll("table tbody tr").length,
      firstId: document.querySelector("table tbody tr td")?.textContent?.trim(),
    }));
    assert.equal(secondInitState.tableCount, 1);
    assert.equal(
      secondInitState.rowCount,
      10,
      "Repeat initialization must not duplicate table rows"
    );
    assert.equal(secondInitState.firstId, "1");

    // 3. Reload the page in the same BrowserContext (re-opens existing IndexedDB).
    await waitForNextDisplay(() => page.reload({ waitUntil: "load" }));
    const reloadState = await page.evaluate(() => ({
      rowCount: document.querySelectorAll("table tbody tr").length,
      firstId: document.querySelector("table tbody tr td")?.textContent?.trim(),
    }));
    assert.equal(reloadState.rowCount, 10);
    assert.equal(reloadState.firstId, "1");

    // 4. Interact twice: click "Last name" header twice and verify 10 rows & single update per click.
    const lastNameHeader = page.locator("table th", { hasText: "Last name" });
    await waitForNextDisplay(() => lastNameHeader.click());
    const afterSort1 = await page.evaluate(() =>
      Array.from(document.querySelectorAll("table tbody tr")).map(
        (tr) => tr.children[1]?.textContent?.trim()
      )
    );
    assert.equal(afterSort1.length, 10);
    assert.equal(afterSort1[0], "Bagshot");

    await waitForNextDisplay(() => lastNameHeader.click());
    const afterSort2 = await page.evaluate(() =>
      Array.from(document.querySelectorAll("table tbody tr")).map(
        (tr) => tr.children[1]?.textContent?.trim()
      )
    );
    assert.deepEqual(
      afterSort2,
      afterSort1,
      "Repeating the same column sort must not duplicate or alter rows"
    );

    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-sorted-twice.png`),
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
          firstInitState,
          secondInitState,
          reloadState,
          sortedLastNames: afterSort2,
          displayCompletedCount,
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
