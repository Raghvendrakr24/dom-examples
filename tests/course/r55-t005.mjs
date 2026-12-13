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

async function runDeterministicTouchSequence(
  browser,
  targetUrl,
  label,
  screenshotDir,
  screenshotPrefix
) {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 800, height: 600 },
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  // Block any unexpected external requests so the test never relies on public APIs.
  await page.route("**/*", (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith("http://127.0.0.1:")) {
      return route.continue();
    }
    return route.abort();
  });

  try {
    await page.goto(targetUrl, { waitUntil: "load" });

    const targets = await page.evaluate(() =>
      ["target1", "target2", "target3", "target4"].map((id) => {
        const el = document.getElementById(id);
        const rect = el.getBoundingClientRect();
        return {
          id,
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2),
          bg: window.getComputedStyle(el).backgroundColor,
        };
      })
    );
    assert.equal(targets.length, 4, "All 4 target regions must exist");

    // Enable deterministic event logging.
    await page.click("#log");

    // Helper to dispatch deterministic TouchEvents with fixed identifiers/coordinates.
    const dispatchTouch = (selector, type, activePoints, changedPoints) =>
      page.evaluate(
        ({ selector, type, activePoints, changedPoints }) => {
          const el = document.querySelector(selector);
          const toTouches = (pts) =>
            pts.map(
              (p) =>
                new Touch({
                  identifier: p.id,
                  target: el,
                  clientX: p.x,
                  clientY: p.y,
                  pageX: p.x,
                  pageY: p.y,
                })
            );
          const touches = toTouches(activePoints);
          const changed = toTouches(changedPoints);
          const ev = new TouchEvent(type, {
            cancelable: true,
            bubbles: true,
            touches,
            targetTouches: touches,
            changedTouches: changed,
          });
          el.dispatchEvent(ev);
        },
        { selector, type, activePoints, changedPoints }
      );

    // 1. Single touch on #target1 -> yellow.
    const t1 = targets[0];
    await dispatchTouch(
      "#target1",
      "touchstart",
      [{ id: 101, x: t1.x, y: t1.y }],
      [{ id: 101, x: t1.x, y: t1.y }]
    );
    const target1ActiveBg = await page.evaluate(
      () => document.getElementById("target1").style.background
    );
    assert.equal(target1ActiveBg, "yellow");

    // 2. Two simultaneous touches on #target2 -> pink.
    const t2 = targets[1];
    await dispatchTouch(
      "#target2",
      "touchstart",
      [
        { id: 201, x: t2.x - 10, y: t2.y },
        { id: 202, x: t2.x + 10, y: t2.y },
      ],
      [{ id: 202, x: t2.x + 10, y: t2.y }]
    );
    const target2ActiveBg = await page.evaluate(
      () => document.getElementById("target2").style.background
    );
    assert.equal(target2ActiveBg, "pink");

    // 3. Three simultaneous touches on #target3 + touchmove -> lightblue + dashed outline.
    const t3 = targets[2];
    const threePts = [
      { id: 301, x: t3.x - 15, y: t3.y },
      { id: 302, x: t3.x, y: t3.y },
      { id: 303, x: t3.x + 15, y: t3.y },
    ];
    await dispatchTouch("#target3", "touchstart", threePts, [threePts[2]]);
    await dispatchTouch("#target3", "touchmove", threePts, [threePts[0]]);
    const target3Active = await page.evaluate(() => {
      const el = document.getElementById("target3");
      return {
        bg: el.style.background,
        outline: el.style.outline,
      };
    });
    assert.equal(target3Active.bg, "lightblue");
    assert.ok(target3Active.outline.includes("dashed"));

    // 4. Touch interaction on #target4 (2-finger pinch move threshold -> green).
    const t4 = targets[3];
    const startPair = [
      { id: 401, x: t4.x - 5, y: t4.y },
      { id: 402, x: t4.x + 5, y: t4.y },
    ];
    await dispatchTouch("#target4", "touchstart", startPair, [startPair[1]]);
    const movePair = [
      { id: 401, x: t4.x - 120, y: t4.y },
      { id: 402, x: t4.x + 120, y: t4.y },
    ];
    await dispatchTouch("#target4", "touchmove", movePair, movePair);
    const target4ActiveBg = await page.evaluate(
      () => document.getElementById("target4").style.background
    );
    assert.equal(target4ActiveBg, "green");

    const outputBeforeClear = await page.evaluate(
      () => document.querySelector("output")?.innerText?.trim() ?? ""
    );
    assert.ok(
      outputBeforeClear.includes("touchStart: touches = 1") &&
        outputBeforeClear.includes("... id = 101"),
      "Output log must deterministically record fixed touch identifiers"
    );

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-${label}.png`),
      });
    }

    // End all touches -> reset backgrounds to white and clear log.
    for (const id of ["target1", "target2", "target3", "target4"]) {
      await dispatchTouch(`#${id}`, "touchend", [], [{ id: 999, x: 0, y: 0 }]);
    }
    const resetState = await page.evaluate(() =>
      ["target1", "target2", "target3", "target4"].map(
        (id) => document.getElementById(id).style.background
      )
    );
    assert.deepEqual(resetState, ["white", "white", "white", "white"]);

    await page.click("#clearlog");
    const outputAfterClear = await page.evaluate(
      () => document.querySelector("output")?.innerHTML ?? ""
    );
    assert.equal(outputAfterClear, "");

    assert.deepEqual(
      pageErrors,
      [],
      `Unexpected page errors in ${label}: ${pageErrors.join("; ")}`
    );

    return {
      targetsCount: targets.length,
      target1ActiveBg,
      target2ActiveBg,
      target3Active,
      target4ActiveBg,
      outputBeforeClear,
      resetState,
      outputAfterClear,
    };
  } finally {
    await context.close();
  }
}

async function main() {
  const port = await getFreePort();
  const targetUrl = `http://127.0.0.1:${port}/touchevents/Multi-touch_interaction.html`;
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

    const runA = await runDeterministicTouchSequence(
      browser,
      targetUrl,
      "context-a",
      screenshotDir,
      screenshotPrefix
    );
    const runB = await runDeterministicTouchSequence(
      browser,
      targetUrl,
      "context-b",
      screenshotDir,
      screenshotPrefix
    );

    assert.deepEqual(
      runA,
      runB,
      "Two fresh browser contexts must produce the exact same DOM state"
    );

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          url: targetUrl,
          deterministicMatch: true,
          state: runA,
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
