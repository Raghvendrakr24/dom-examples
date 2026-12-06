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
  const targetUrl = `http://127.0.0.1:${port}/resize-event/index.html`;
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
      viewport: { width: 800, height: 600 },
    });
    const page = await context.newPage();

    const pageErrors = [];
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-initial.png`),
      });
    }

    // 1. Verify no positive tabindex values exist on the page.
    const positiveTabindexElements = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("[tabindex]"))
        .map((el) => ({
          tag: el.tagName,
          id: el.id || null,
          tabindex: Number(el.getAttribute("tabindex")),
        }))
        .filter((item) => item.tabindex > 0);
    });
    assert.deepEqual(
      positiveTabindexElements,
      [],
      "Page must not introduce any positive tabindex attributes"
    );

    // 2. Verify #height and #width anchors exist and initial layout is intact.
    const heightSpan = page.locator("#height");
    const widthSpan = page.locator("#width");
    await assert.doesNotReject(async () => {
      assert.equal(await heightSpan.count(), 1, "#height span must exist");
      assert.equal(await widthSpan.count(), 1, "#width span must exist");
    });

    const skipLink = page.locator('a.skip-link[href="#main-content"]');
    assert.equal(
      await skipLink.count(),
      1,
      "Skip-to-content link targeting #main-content must exist"
    );

    const initialSkipBox = await skipLink.boundingBox();
    assert.ok(initialSkipBox, "Skip link should have a layout box");
    assert.ok(
      initialSkipBox.x + initialSkipBox.width <= 0,
      `Skip link should be off-screen before focus so CSS layout is unchanged (got x=${initialSkipBox.x}, width=${initialSkipBox.width})`
    );

    const mainRegion = page.locator("main#main-content");
    assert.equal(
      await mainRegion.count(),
      1,
      "<main id='main-content'> landmark must exist"
    );
    const mainParagraphs = mainRegion.locator("p");
    assert.equal(
      await mainParagraphs.count(),
      3,
      "All three demo paragraphs should remain inside #main-content"
    );

    // 3. Test Tab traversal and visible focus on the skip-to-content link.
    await page.keyboard.press("Tab");

    const activeAfterTab = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const styles = window.getComputedStyle(el);
      return {
        tagName: el.tagName,
        className: el.className,
        href: el.getAttribute("href"),
        text: el.textContent?.trim(),
        display: styles.display,
        visibility: styles.visibility,
        opacity: styles.opacity,
        outlineStyle: styles.outlineStyle,
        outlineWidth: styles.outlineWidth,
      };
    });

    assert.ok(activeAfterTab, "An element must receive focus on Tab");
    assert.equal(activeAfterTab.tagName, "A");
    assert.equal(activeAfterTab.className, "skip-link");
    assert.equal(activeAfterTab.href, "#main-content");
    assert.equal(activeAfterTab.visibility, "visible");
    assert.notEqual(activeAfterTab.display, "none");
    assert.notEqual(activeAfterTab.opacity, "0");
    assert.notEqual(activeAfterTab.outlineStyle, "none");
    assert.ok(
      parseFloat(activeAfterTab.outlineWidth) >= 2,
      `Expected visible focus outline >= 2px, got ${activeAfterTab.outlineWidth}`
    );

    const focusedSkipBox = await skipLink.boundingBox();
    assert.ok(focusedSkipBox, "Focused skip link must have a bounding box");
    assert.ok(
      focusedSkipBox.x >= 0 &&
        focusedSkipBox.y >= 0 &&
        focusedSkipBox.width > 0 &&
        focusedSkipBox.height > 0,
      `Focused skip link must be visible inside viewport (got ${JSON.stringify(focusedSkipBox)})`
    );

    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-focused.png`),
      });
    }

    // 4. Test keyboard activation via Enter.
    await page.keyboard.press("Enter");

    const afterActivation = await page.evaluate(() => ({
      hash: window.location.hash,
      activeTag: document.activeElement?.tagName,
      activeId: document.activeElement?.id,
    }));

    assert.equal(
      afterActivation.hash,
      "#main-content",
      "Activating skip link with Enter must update location.hash to #main-content"
    );
    assert.equal(
      afterActivation.activeId,
      "main-content",
      "Activating skip link with Enter must move focus to #main-content"
    );

    // 5. Verify the demonstrated resize event behavior on #height and #width.
    await page.setViewportSize({ width: 900, height: 650 });
    await page.waitForFunction(
      () =>
        document.querySelector("#height")?.textContent === "650" &&
        document.querySelector("#width")?.textContent === "900"
    );

    await page.setViewportSize({ width: 720, height: 540 });
    await page.waitForFunction(
      () =>
        document.querySelector("#height")?.textContent === "540" &&
        document.querySelector("#width")?.textContent === "720"
    );

    const resizeValues = await page.evaluate(() => ({
      heightText: document.querySelector("#height")?.textContent,
      widthText: document.querySelector("#width")?.textContent,
      innerHeight: String(window.innerHeight),
      innerWidth: String(window.innerWidth),
    }));

    assert.equal(resizeValues.heightText, resizeValues.innerHeight);
    assert.equal(resizeValues.widthText, resizeValues.innerWidth);

    // 6. Reject any unexpected page errors.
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
          activeAfterTab,
          focusedSkipBox,
          afterActivation,
          resizeValues,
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
