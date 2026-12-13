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

async function checkViewportAndPreferences(
  browser,
  targetUrl,
  viewport,
  screenshotDir,
  screenshotPrefix
) {
  const context = await browser.newContext({
    viewport,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    await page.goto(targetUrl, { waitUntil: "load" });

    // Verify reduced-motion preference is active and no CSS animations are running.
    const motionState = await page.evaluate(() => ({
      prefersReducedMotion: window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches,
      runningAnimations: document.getAnimations().length,
      instructionsText:
        document.querySelector("#instructions")?.textContent?.trim() ?? null,
      visualInfoText:
        document.querySelector("#visual-info")?.textContent?.trim() ?? null,
      windowInfoText:
        document.querySelector("#window-info")?.textContent?.trim() ?? null,
    }));

    assert.equal(motionState.prefersReducedMotion, true);
    assert.equal(
      motionState.runningAnimations,
      0,
      "Page should have no active CSS animations under prefers-reduced-motion: reduce"
    );
    assert.ok(
      motionState.instructionsText?.includes("scrolling around"),
      "#instructions must be present and readable"
    );
    assert.ok(
      motionState.visualInfoText?.includes("Visual viewport"),
      "#visual-info must be rendered"
    );
    assert.ok(
      motionState.windowInfoText?.includes("Window scrollX"),
      "#window-info must be rendered"
    );

    // Check no positive tabindex attributes exist.
    const positiveTabindex = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[tabindex]"))
        .map((el) => Number(el.getAttribute("tabindex")))
        .filter((n) => n > 0)
    );
    assert.deepEqual(
      positiveTabindex,
      [],
      "No positive tabindex may be introduced"
    );

    // Press Tab and verify visible keyboard focus indicator at this viewport width.
    await page.keyboard.press("Tab");

    const focusState = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) {
        return null;
      }
      const styles = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        tagName: el.tagName,
        className: el.className,
        href: el.getAttribute("href"),
        display: styles.display,
        visibility: styles.visibility,
        opacity: styles.opacity,
        outlineStyle: styles.outlineStyle,
        outlineWidth: styles.outlineWidth,
        rect: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          right: rect.right,
          bottom: rect.bottom,
        },
      };
    });

    assert.ok(
      focusState,
      `Keyboard Tab must move focus to an interactive/focusable control at ${viewport.width}x${viewport.height}`
    );
    assert.equal(focusState.visibility, "visible");
    assert.notEqual(focusState.display, "none");
    assert.notEqual(focusState.outlineStyle, "none");
    assert.ok(
      parseFloat(focusState.outlineWidth) >= 2,
      `Expected visible focus outline >= 2px, got ${focusState.outlineWidth}`
    );
    assert.ok(
      focusState.rect.x >= 0 &&
        focusState.rect.y >= 0 &&
        focusState.rect.right <= viewport.width &&
        focusState.rect.bottom <= viewport.height,
      `Focused element must fit visibly inside viewport ${viewport.width}x${viewport.height}: ${JSON.stringify(focusState.rect)}`
    );

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(
          screenshotDir,
          `${screenshotPrefix}-${viewport.width}x${viewport.height}.png`
        ),
      });
    }

    // Activate skip link via Enter and verify focus moves to #instructions.
    await page.keyboard.press("Enter");
    const activated = await page.evaluate(() => ({
      hash: window.location.hash,
      activeId: document.activeElement?.id ?? null,
    }));
    assert.equal(activated.hash, "#instructions");
    assert.equal(activated.activeId, "instructions");

    // Verify scrolling updates #window-info and #output works under reduced motion.
    await page.evaluate(() => window.scrollTo(120, 80));
    await page.waitForFunction(() =>
      document
        .querySelector("#window-info")
        ?.textContent?.includes("Window scrollX: 120.00 scrollY: 80.00")
    );

    const afterScroll = await page.evaluate(() => ({
      windowInfoText: document.querySelector("#window-info")?.textContent?.trim(),
      visualInfoText: document.querySelector("#visual-info")?.textContent?.trim(),
      outputVisible:
        window.getComputedStyle(document.querySelector("#output")).display !==
        "none",
    }));
    assert.ok(afterScroll.outputVisible, "#output must stay visible after scroll");

    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);
    return { motionState, focusState, activated, afterScroll };
  } finally {
    await context.close();
  }
}

async function main() {
  const port = await getFreePort();
  const targetUrl = `http://127.0.0.1:${port}/visual-viewport-api/index.html`;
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

    const mobile = await checkViewportAndPreferences(
      browser,
      targetUrl,
      { width: 360, height: 800 },
      screenshotDir,
      screenshotPrefix
    );
    const desktop = await checkViewportAndPreferences(
      browser,
      targetUrl,
      { width: 1280, height: 800 },
      screenshotDir,
      screenshotPrefix
    );

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          url: targetUrl,
          viewports: {
            "360x800": mobile,
            "1280x800": desktop,
          },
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
