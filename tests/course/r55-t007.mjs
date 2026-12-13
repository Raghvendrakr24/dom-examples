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
  // Verify the README documents the actual entry point and setup command.
  const readmePath = path.join(repoRoot, "css-carousels", "README.md");
  const readmeText = await fs.readFile(readmePath, "utf8");
  assert.ok(
    readmeText.includes("css-carousels/scroll-button-scroll-marker/index.html"),
    "README must document the actual entry point css-carousels/scroll-button-scroll-marker/index.html"
  );
  assert.ok(
    readmeText.includes("python3 -m http.server"),
    "README must document the local setup command"
  );

  const port = await getFreePort();
  const targetUrl = `http://127.0.0.1:${port}/css-carousels/scroll-button-scroll-marker/index.html`;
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
      viewport: { width: 1000, height: 700 },
    });

    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(targetUrl, { waitUntil: "load" });

    // Step 1: Verify documented heading and horizontal grid carousel layout.
    const layoutObservation = await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      const ul = document.querySelector("ul");
      const ulStyles = ul ? window.getComputedStyle(ul) : null;
      const slides = Array.from(document.querySelectorAll("ul > li"));
      return {
        headingText: h1?.textContent?.trim() ?? null,
        ulDisplay: ulStyles?.display ?? null,
        ulOverflowX: ulStyles?.overflowX ?? null,
        ulHeight: ulStyles?.height ?? null,
        slideCount: slides.length,
        slideHeadings: slides.map(
          (li) => li.querySelector("h2")?.textContent?.trim() ?? null
        ),
        scrollWidth: ul ? ul.scrollWidth : 0,
        clientWidth: ul ? ul.clientWidth : 0,
        initialScrollLeft: ul ? ul.scrollLeft : 0,
      };
    });

    assert.equal(layoutObservation.headingText, "CSS carousel demo 1");
    assert.equal(layoutObservation.ulDisplay, "grid");
    assert.equal(layoutObservation.ulOverflowX, "scroll");
    assert.equal(layoutObservation.ulHeight, "400px");
    assert.equal(layoutObservation.slideCount, 4);
    assert.deepEqual(layoutObservation.slideHeadings, [
      "Page 1",
      "Page 2",
      "Page 3",
      "Page 4",
    ]);
    assert.ok(
      layoutObservation.scrollWidth > layoutObservation.clientWidth,
      `Expected horizontal carousel scrollWidth (${layoutObservation.scrollWidth}) > clientWidth (${layoutObservation.clientWidth})`
    );
    assert.equal(layoutObservation.initialScrollLeft, 0);

    // Step 2: Verify Page 1 controls (a and button) match walkthrough selectors and are visible.
    const page1 = page.locator("ul > li").nth(0);
    const page1Link = page1.locator('a[href="#"]');
    const page1Button = page1.locator("button");
    assert.equal(await page1Link.textContent(), "A demo link");
    assert.equal(await page1Button.textContent(), "Press me");
    const page1ButtonBox = await page1Button.boundingBox();
    assert.ok(
      page1ButtonBox &&
        page1ButtonBox.x >= 0 &&
        page1ButtonBox.x + page1ButtonBox.width <= 1000,
      `Page 1 button must be visible in viewport: ${JSON.stringify(page1ButtonBox)}`
    );

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-page1.png`),
      });
    }

    // Step 3: Click Page 1 button and scroll horizontally to Page 2.
    await page1Button.click();
    const afterScroll = await page.evaluate(() => {
      const ul = document.querySelector("ul");
      ul.scrollTo({ left: ul.clientWidth, behavior: "instant" });
      const page2 = document.querySelectorAll("ul > li")[1];
      const page2Rect = page2.getBoundingClientRect();
      return {
        scrollLeft: ul.scrollLeft,
        page2Heading: page2.querySelector("h2")?.textContent?.trim() ?? null,
        page2Rect: {
          x: page2Rect.x,
          width: page2Rect.width,
          right: page2Rect.right,
        },
      };
    });

    assert.ok(
      afterScroll.scrollLeft > 0,
      `Expected scrollLeft > 0 after scrolling to Page 2, got ${afterScroll.scrollLeft}`
    );
    assert.equal(afterScroll.page2Heading, "Page 2");
    assert.ok(
      afterScroll.page2Rect.x >= -1 && afterScroll.page2Rect.right <= 1001,
      `Page 2 must be scrolled into viewport: ${JSON.stringify(afterScroll.page2Rect)}`
    );

    const page2 = page.locator("ul > li").nth(1);
    assert.equal(await page2.locator('a[href="#"]').textContent(), "A demo link");
    assert.equal(await page2.locator("button").textContent(), "Press me");

    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-page2.png`),
      });
    }

    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          url: targetUrl,
          layoutObservation,
          afterScroll,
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
