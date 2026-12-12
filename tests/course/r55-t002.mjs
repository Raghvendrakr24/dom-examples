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
  let skipNegative = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--target-url" && argv[i + 1]) {
      targetUrl = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--skip-negative") {
      skipNegative = true;
    }
  }
  return { targetUrl, skipNegative };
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

function installWebGpuStub() {
  // Stub WebGPU constants and navigator.gpu so script.js executes without physical GPU hardware.
  window.GPUBufferUsage ??= {
    MAP_READ: 0x0001,
    MAP_WRITE: 0x0002,
    COPY_SRC: 0x0004,
    COPY_DST: 0x0008,
    INDEX: 0x0010,
    VERTEX: 0x0020,
    UNIFORM: 0x0040,
    STORAGE: 0x0080,
    INDIRECT: 0x0100,
    QUERY_RESOLVE: 0x0200,
  };
  window.GPUShaderStage ??= {
    VERTEX: 0x1,
    FRAGMENT: 0x2,
    COMPUTE: 0x4,
  };
  window.GPUMapMode ??= {
    READ: 0x0001,
    WRITE: 0x0002,
  };

  const mockDevice = {
    createShaderModule: ({ code }) => ({ code }),
    createBuffer: ({ size, usage }) => {
      const buffer = new ArrayBuffer(size);
      const view = new Float32Array(buffer);
      for (let i = 0; i < view.length; i += 1) {
        view[i] = i * 1000 + (i % 64);
      }
      return {
        size,
        usage,
        mapAsync: async () => {},
        getMappedRange: (offset = 0, length = size) =>
          buffer.slice(offset, offset + length),
        unmap: () => {},
      };
    },
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipeline: () => ({}),
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: () => {},
        setBindGroup: () => {},
        dispatchWorkgroups: () => {},
        end: () => {},
      }),
      copyBufferToBuffer: () => {},
      finish: () => ({}),
    }),
    queue: {
      submit: () => {},
    },
  };

  Object.defineProperty(navigator, "gpu", {
    configurable: true,
    value: {
      requestAdapter: async () => ({
        requestDevice: async () => mockDevice,
      }),
    },
  });
}

async function checkViewport(
  context,
  targetUrl,
  viewport,
  screenshotDir,
  screenshotPrefix
) {
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  let sawComputedFloatArray = false;

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
    const text = msg.text();
    if (text.includes("Float32Array")) {
      sawComputedFloatArray = true;
    }
  });

  try {
    await page.addInitScript(installWebGpuStub);
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    const consoleLogPromise = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("Float32Array"),
      timeout: 5000,
    });
    await page.goto(targetUrl, { waitUntil: "load" });
    await consoleLogPromise;

    if (screenshotDir) {
      await fs.mkdir(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(
          screenshotDir,
          `${screenshotPrefix}-${viewport.width}x${viewport.height}.png`
        ),
      });
    }

    assert.deepEqual(
      pageErrors,
      [],
      `Unexpected page errors at ${viewport.width}x${viewport.height}: ${pageErrors.join("; ")}`
    );
    assert.deepEqual(
      consoleErrors,
      [],
      `Unexpected console errors at ${viewport.width}x${viewport.height}: ${consoleErrors.join("; ")}`
    );
    assert.ok(
      sawComputedFloatArray,
      `Expected stubbed WebGPU compute Float32Array log at ${viewport.width}x${viewport.height}`
    );

    const layout = await page.evaluate(() => {
      const viewportMeta = document.querySelector('meta[name="viewport"]');
      const main = document.querySelector("main");
      const h1 = main ? main.querySelector("h1") : document.querySelector("h1");
      const docEl = document.documentElement;
      const body = document.body;

      const mainRect = main ? main.getBoundingClientRect() : null;
      const mainStyles = main ? window.getComputedStyle(main) : null;
      const h1Rect = h1 ? h1.getBoundingClientRect() : null;
      const h1Styles = h1 ? window.getComputedStyle(h1) : null;

      return {
        viewportMetaContent: viewportMeta?.getAttribute("content") ?? null,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: docEl.scrollWidth,
        docClientWidth: docEl.clientWidth,
        bodyScrollWidth: body.scrollWidth,
        hasMain: Boolean(main),
        mainVisible: mainStyles
          ? mainStyles.display !== "none" &&
            mainStyles.visibility !== "hidden" &&
            mainStyles.opacity !== "0"
          : false,
        mainRect: mainRect
          ? {
              x: mainRect.x,
              y: mainRect.y,
              width: mainRect.width,
              height: mainRect.height,
              right: mainRect.right,
              bottom: mainRect.bottom,
            }
          : null,
        h1Text: h1?.textContent?.trim() ?? null,
        h1InMain: Boolean(main && h1 && main.contains(h1)),
        h1Visible: h1Styles
          ? h1Styles.display !== "none" &&
            h1Styles.visibility !== "hidden" &&
            h1Styles.opacity !== "0"
          : false,
        h1Rect: h1Rect
          ? {
              x: h1Rect.x,
              y: h1Rect.y,
              width: h1Rect.width,
              height: h1Rect.height,
              right: h1Rect.right,
              bottom: h1Rect.bottom,
            }
          : null,
      };
    });

    assert.ok(
      layout.viewportMetaContent &&
        layout.viewportMetaContent.includes("width=device-width"),
      `Missing width=device-width viewport meta tag (got ${layout.viewportMetaContent})`
    );
    assert.ok(layout.hasMain, "Page must render a <main> content region");
    assert.ok(layout.mainVisible, "<main> region must be visible");
    assert.ok(layout.h1InMain, "<h1> must be inside <main>");
    assert.equal(layout.h1Text, "WebGPU data");
    assert.ok(layout.h1Visible, "<h1> must be visible");

    assert.ok(
      layout.docScrollWidth <= layout.innerWidth,
      `Horizontal overflow on documentElement at ${viewport.width}x${viewport.height}: scrollWidth=${layout.docScrollWidth} > innerWidth=${layout.innerWidth}`
    );
    assert.ok(
      layout.bodyScrollWidth <= layout.innerWidth,
      `Horizontal overflow on body at ${viewport.width}x${viewport.height}: scrollWidth=${layout.bodyScrollWidth} > innerWidth=${layout.innerWidth}`
    );

    assert.ok(
      layout.mainRect && layout.mainRect.width > 0 && layout.mainRect.height > 0
    );
    assert.ok(
      layout.mainRect.x >= 0 && layout.mainRect.right <= layout.innerWidth,
      `<main> is clipped horizontally at ${viewport.width}x${viewport.height}: ${JSON.stringify(layout.mainRect)}`
    );

    assert.ok(
      layout.h1Rect && layout.h1Rect.width > 0 && layout.h1Rect.height > 0
    );
    assert.ok(
      layout.h1Rect.x >= 0 && layout.h1Rect.right <= layout.innerWidth,
      `<h1> is clipped horizontally at ${viewport.width}x${viewport.height}: ${JSON.stringify(layout.h1Rect)}`
    );
    assert.ok(
      layout.h1Rect.y >= layout.mainRect.y &&
        layout.h1Rect.bottom <= layout.mainRect.bottom + 1,
      `<h1> is clipped outside <main> vertical bounds at ${viewport.width}x${viewport.height}`
    );

    return layout;
  } finally {
    await page.close();
  }
}

async function runNegativeCheck() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "r55-t002-neg-"));
  const demoDir = path.join(repoRoot, "webgpu-compute-demo");
  const port = await getFreePort();
  const brokenUrl = `http://127.0.0.1:${port}/index.html`;
  let negServer;

  try {
    const originalHtml = await fs.readFile(
      path.join(demoDir, "index.html"),
      "utf8"
    );
    const brokenHtml = originalHtml.replace(
      /<meta\s+name=["']viewport["'][^>]*>\s*/i,
      ""
    );
    assert.notEqual(
      brokenHtml,
      originalHtml,
      "Negative check setup must strip the viewport meta tag"
    );

    await fs.writeFile(path.join(tempDir, "index.html"), brokenHtml, "utf8");
    await fs.copyFile(
      path.join(demoDir, "script.js"),
      path.join(tempDir, "script.js")
    );

    negServer = spawn(
      "python3",
      ["-m", "http.server", String(port), "--bind", "127.0.0.1"],
      {
        cwd: tempDir,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    await waitForServerReady(brokenUrl, negServer);

    const childResult = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [__filename, "--target-url", brokenUrl, "--skip-negative"],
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
      child.on("exit", (code) => {
        resolve({ code, stdout, stderr });
      });
    });

    assert.notEqual(
      childResult.code,
      0,
      "Negative check must exit non-zero when viewport meta tag is missing"
    );
    assert.ok(
      childResult.stderr.includes("Missing width=device-width viewport meta tag"),
      `Expected missing viewport assertion message in negative check stderr, got: ${childResult.stderr}`
    );

    return {
      exitCode: childResult.code,
      expectedFailureMatched: true,
    };
  } finally {
    await stopServer(negServer);
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const { targetUrl: overrideUrl, skipNegative } = parseArgs(
    process.argv.slice(2)
  );
  const screenshotDir = process.env.R55_SCREENSHOT_DIR || "";
  const screenshotPrefix = process.env.R55_SCREENSHOT_PREFIX || "run";

  let serverProc = null;
  let targetUrl = overrideUrl;
  let serverLogs = "";

  if (!targetUrl) {
    const port = await getFreePort();
    targetUrl = `http://127.0.0.1:${port}/webgpu-compute-demo/index.html`;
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
  let context;

  try {
    if (serverProc) {
      await waitForServerReady(targetUrl, serverProc);
    }

    browser = await chromium.launch({ headless: true });
    context = await browser.newContext();

    const mobile = await checkViewport(
      context,
      targetUrl,
      { width: 360, height: 800 },
      screenshotDir,
      screenshotPrefix
    );
    const desktop = await checkViewport(
      context,
      targetUrl,
      { width: 1280, height: 800 },
      screenshotDir,
      screenshotPrefix
    );

    assert.equal(
      mobile.h1Text,
      desktop.h1Text,
      "Mobile and desktop viewports should render identical heading content"
    );

    const negativeCheck = skipNegative ? null : await runNegativeCheck();

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          url: targetUrl,
          stubbedWebGPU: true,
          viewports: {
            "360x800": mobile,
            "1280x800": desktop,
          },
          negativeCheck,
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
