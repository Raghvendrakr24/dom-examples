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

async function testSupportedPath(
  browser,
  targetUrl,
  screenshotDir,
  screenshotPrefix
) {
  const context = await browser.newContext({
    viewport: { width: 1000, height: 700 },
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    await page.goto(targetUrl, { waitUntil: "load" });

    const supportInfo = await page.evaluate(() => ({
      scrollButton: CSS.supports("selector(::scroll-button(*))"),
      scrollMarker: CSS.supports("selector(::scroll-marker)"),
      anchorName: CSS.supports("anchor-name: --myCarousel"),
    }));
    assert.ok(
      supportInfo.scrollButton && supportInfo.scrollMarker,
      `Expected Chromium to support CSS carousel selectors: ${JSON.stringify(supportInfo)}`
    );

    const domState = await page.evaluate(() => {
      const ul = document.querySelector("ul");
      const items = document.querySelectorAll("ul > li");
      const links = document.querySelectorAll("ul a");
      const buttons = document.querySelectorAll("ul button");
      const fallback = document.querySelector(".carousel-fallback");
      const fallbackStyle = fallback
        ? window.getComputedStyle(fallback)
        : null;
      return {
        hasUl: Boolean(ul),
        itemCount: items.length,
        linkCount: links.length,
        buttonCount: buttons.length,
        scrollWidth: ul ? ul.scrollWidth : 0,
        clientWidth: ul ? ul.clientWidth : 0,
        initialScrollLeft: ul ? ul.scrollLeft : 0,
        hasFallbackEl: Boolean(fallback),
        fallbackDisplay: fallbackStyle ? fallbackStyle.display : null,
      };
    });

    assert.ok(domState.hasUl, "Carousel <ul> must exist");
    assert.equal(domState.itemCount, 4, "Carousel must render 4 pages");
    assert.equal(domState.linkCount, 4, "Each page must have a demo <a> link");
    assert.equal(
      domState.buttonCount,
      4,
      "Each page must have a <button> control"
    );
    assert.ok(
      domState.scrollWidth > domState.clientWidth,
      `Carousel <ul> must overflow horizontally for scrolling (scrollWidth=${domState.scrollWidth}, clientWidth=${domState.clientWidth})`
    );
    assert.ok(
      domState.hasFallbackEl,
      "Page must include a .carousel-fallback notice element"
    );
    assert.equal(
      domState.fallbackDisplay,
      "none",
      "Fallback notice must stay hidden when carousel features are supported"
    );

    // Exercise horizontal scroll and interactive controls inside the carousel.
    await page.locator("ul > li").first().locator("button").click();
    const afterScrollLeft = await page.evaluate(() => {
      const ul = document.querySelector("ul");
      ul.scrollTo({ left: ul.clientWidth, behavior: "instant" });
      return ul.scrollLeft;
    });
    assert.ok(
      afterScrollLeft > 0,
      `Expected horizontal carousel scrollLeft > 0, got ${afterScrollLeft}`
    );

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-supported.png`),
      });
    }

    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);
    return { supportInfo, domState, afterScrollLeft };
  } finally {
    await context.close();
  }
}

async function testUnsupportedPath(
  browser,
  targetUrl,
  screenshotDir,
  screenshotPrefix
) {
  const context = await browser.newContext({
    viewport: { width: 1000, height: 700 },
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  // Stub CSS.supports to simulate a browser without ::scroll-button() / ::scroll-marker support.
  await page.addInitScript(() => {
    const origSupports = CSS.supports.bind(CSS);
    CSS.supports = (conditionText, value) => {
      if (
        typeof conditionText === "string" &&
        (conditionText.includes("::scroll-button") ||
          conditionText.includes("::scroll-marker") ||
          conditionText.includes("scroll-marker-group"))
      ) {
        return false;
      }
      return value !== undefined
        ? origSupports(conditionText, value)
        : origSupports(conditionText);
    };
  });

  try {
    await page.goto(targetUrl, { waitUntil: "load" });

    const unsupportedState = await page.evaluate(() => {
      const fallback = document.querySelector(".carousel-fallback");
      const fallbackStyle = fallback
        ? window.getComputedStyle(fallback)
        : null;
      const ul = document.querySelector("ul");
      const firstButton = document.querySelector("ul button");
      const firstLink = document.querySelector("ul a");
      return {
        supportAttr:
          document.documentElement.getAttribute("data-carousel-support"),
        hasFallbackEl: Boolean(fallback),
        fallbackDisplay: fallbackStyle ? fallbackStyle.display : null,
        fallbackVisibility: fallbackStyle ? fallbackStyle.visibility : null,
        fallbackText: fallback ? fallback.textContent.trim() : null,
        ulScrollable: ul ? ul.scrollWidth > ul.clientWidth : false,
        firstButtonEnabled: firstButton ? !firstButton.disabled : false,
        firstLinkHref: firstLink ? firstLink.getAttribute("href") : null,
      };
    });

    assert.equal(
      unsupportedState.supportAttr,
      "unsupported",
      "Document root must record data-carousel-support='unsupported' when feature is absent"
    );
    assert.ok(
      unsupportedState.hasFallbackEl,
      "Fallback notice element must exist"
    );
    assert.notEqual(
      unsupportedState.fallbackDisplay,
      "none",
      "Fallback notice must be visible when carousel selectors are unsupported"
    );
    assert.equal(unsupportedState.fallbackVisibility, "visible");
    assert.ok(
      unsupportedState.fallbackText &&
        unsupportedState.fallbackText.includes("::scroll-button()"),
      `Fallback text must explain missing carousel support (got: ${unsupportedState.fallbackText})`
    );
    assert.ok(
      unsupportedState.ulScrollable,
      "Horizontal scrolling fallback must still work when carousel buttons are unsupported"
    );
    assert.ok(
      unsupportedState.firstButtonEnabled &&
        unsupportedState.firstLinkHref === "#",
      "Page <a> and <button> controls must remain usable in fallback mode"
    );

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-unsupported.png`),
      });
    }

    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);
    return unsupportedState;
  } finally {
    await context.close();
  }
}

async function main() {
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
  try {
    await waitForServerReady(targetUrl, serverProc);
    browser = await chromium.launch({ headless: true });

    const supported = await testSupportedPath(
      browser,
      targetUrl,
      screenshotDir,
      screenshotPrefix
    );
    const unsupported = await testUnsupportedPath(
      browser,
      targetUrl,
      screenshotDir,
      screenshotPrefix
    );

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          url: targetUrl,
          supported,
          unsupported,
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
    if (browser) await browser.close();
    await stopServer(serverProc);
  }
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exitCode = 1;
});
