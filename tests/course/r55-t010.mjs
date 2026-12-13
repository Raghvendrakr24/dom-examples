import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");

function parseArgs(argv) {
  let targetUrl = "";
  let skipMutation = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--target-url" && argv[i + 1]) {
      targetUrl = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--skip-mutation") {
      skipMutation = true;
    }
  }
  return { targetUrl, skipMutation };
}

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

async function verifyTouchBehaviors(
  browser,
  targetUrl,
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
          initialBg: window.getComputedStyle(el).backgroundColor,
        };
      })
    );
    assert.equal(targets.length, 4, "All 4 touch target boxes must exist");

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

    // 1. Single touch on #target1 -> yellow (distinguishes missing ontouchstart binding).
    const t1 = targets[0];
    await dispatchTouch(
      "#target1",
      "touchstart",
      [{ id: 101, x: t1.x, y: t1.y }],
      [{ id: 101, x: t1.x, y: t1.y }]
    );
    const t1State = await page.evaluate(() => {
      const el = document.getElementById("target1");
      return {
        inlineBg: el.style.background,
        computedBg: window.getComputedStyle(el).backgroundColor,
      };
    });
    assert.equal(
      t1State.inlineBg,
      "yellow",
      `Expected #target1 background to become 'yellow' on single touchstart, got '${t1State.inlineBg}'`
    );
    assert.equal(t1State.computedBg, "rgb(255, 255, 0)");

    // 2. Two touches on #target2 -> pink.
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
    const t2InlineBg = await page.evaluate(
      () => document.getElementById("target2").style.background
    );
    assert.equal(t2InlineBg, "pink");

    // 3. Three touches + touchmove on #target3 -> lightblue + dashed outline.
    const t3 = targets[2];
    const threePts = [
      { id: 301, x: t3.x - 15, y: t3.y },
      { id: 302, x: t3.x, y: t3.y },
      { id: 303, x: t3.x + 15, y: t3.y },
    ];
    await dispatchTouch("#target3", "touchstart", threePts, [threePts[2]]);
    await dispatchTouch("#target3", "touchmove", threePts, [threePts[0]]);
    const t3State = await page.evaluate(() => {
      const el = document.getElementById("target3");
      return {
        bg: el.style.background,
        outline: el.style.outline,
      };
    });
    assert.equal(t3State.bg, "lightblue");
    assert.ok(t3State.outline.includes("dashed"));

    // 4. Two-finger pinch/move on #target4 -> green.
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
    const t4InlineBg = await page.evaluate(
      () => document.getElementById("target4").style.background
    );
    assert.equal(t4InlineBg, "green");

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, `${screenshotPrefix}-active.png`),
      });
    }

    // 5. End touches -> restore background to white and outline to 1px solid black.
    for (const id of ["target1", "target2", "target3", "target4"]) {
      await dispatchTouch(`#${id}`, "touchend", [], [{ id: 999, x: 0, y: 0 }]);
    }
    const resetStates = await page.evaluate(() =>
      ["target1", "target2", "target3", "target4"].map((id) => {
        const el = document.getElementById(id);
        return {
          bg: el.style.background,
          outline: el.style.outline,
        };
      })
    );
    assert.deepEqual(
      resetStates,
      Array(4).fill({ bg: "white", outline: "1px solid black" })
    );

    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);

    return {
      t1State,
      t2InlineBg,
      t3State,
      t4InlineBg,
      resetStates,
    };
  } finally {
    await context.close();
  }
}

async function runDeliberateMutationCheck() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "r55-t010-mut-"));
  const sourcePath = path.join(
    repoRoot,
    "touchevents",
    "Multi-touch_interaction.html"
  );
  const port = await getFreePort();
  const mutatedUrl = `http://127.0.0.1:${port}/Multi-touch_interaction.html`;
  let mutServer;

  try {
    const originalHtml = await fs.readFile(sourcePath, "utf8");
    const mutatedHtml = originalHtml.replace(
      "el.ontouchstart = start_handler;",
      "// deliberate mutation: el.ontouchstart = start_handler;"
    );
    assert.notEqual(
      mutatedHtml,
      originalHtml,
      "Mutation fixture must remove the ontouchstart binding"
    );

    await fs.writeFile(
      path.join(tempDir, "Multi-touch_interaction.html"),
      mutatedHtml,
      "utf8"
    );

    mutServer = spawn(
      "python3",
      ["-m", "http.server", String(port), "--bind", "127.0.0.1"],
      {
        cwd: tempDir,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    await waitForServerReady(mutatedUrl, mutServer);

    const childResult = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [__filename, "--target-url", mutatedUrl, "--skip-mutation"],
        {
          cwd: repoRoot,
          env: { ...process.env, R55_SCREENSHOT_DIR: "" },
          stdio: ["ignore", "pipe", "pipe"],
        }
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      child.on("error", reject);
      child.on("exit", (code) => resolve({ code, stdout, stderr }));
    });

    assert.notEqual(
      childResult.code,
      0,
      "Deliberate ontouchstart mutation must cause the regression check to exit non-zero"
    );
    assert.ok(
      childResult.stderr.includes(
        "Expected #target1 background to become 'yellow' on single touchstart"
      ),
      `Expected #target1 touchstart failure message, got: ${childResult.stderr}`
    );

    return {
      exitCode: childResult.code,
      mutationCaught: true,
    };
  } finally {
    await stopServer(mutServer);
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const { targetUrl: overrideUrl, skipMutation } = parseArgs(
    process.argv.slice(2)
  );
  const screenshotDir = process.env.R55_SCREENSHOT_DIR || "";
  const screenshotPrefix = process.env.R55_SCREENSHOT_PREFIX || "run";

  let serverProc = null;
  let targetUrl = overrideUrl;
  let serverLogs = "";

  if (!targetUrl) {
    const port = await getFreePort();
    targetUrl = `http://127.0.0.1:${port}/touchevents/Multi-touch_interaction.html`;
    serverProc = spawn(
      "python3",
      ["-m", "http.server", String(port), "--bind", "127.0.0.1"],
      {
        cwd: repoRoot,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    serverProc.stderr.on("data", (chunk) => {
      serverLogs += chunk.toString();
    });
  }

  let browser;
  try {
    if (serverProc) {
      await waitForServerReady(targetUrl, serverProc);
    }
    browser = await chromium.launch({ headless: true });

    const verified = await verifyTouchBehaviors(
      browser,
      targetUrl,
      screenshotDir,
      screenshotPrefix
    );
    const mutationCheck = skipMutation
      ? null
      : await runDeliberateMutationCheck();

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          url: targetUrl,
          verified,
          mutationCheck,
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
