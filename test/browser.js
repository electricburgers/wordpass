// Minimal Chrome DevTools Protocol harness (no dependencies, Node 22+).
// Set CHROME_PATH to use a browser installed somewhere else.
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };

function findBrowser() {
  const found = [
    process.env.CHROME_PATH,
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome",
  ].find((p) => p && fs.existsSync(p));
  if (!found) throw new Error("No Chromium-based browser found. Set CHROME_PATH.");
  return found;
}

// Static server for the app. "/__frame" embeds it, to test the frame guard.
async function serve() {
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://x");
    if (pathname === "/__frame") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end('<!doctype html><iframe src="/index.html"></iframe>');
    }
    const file = path.join(ROOT, pathname === "/" ? "index.html" : pathname);
    if (!file.startsWith(ROOT + path.sep)) return res.writeHead(403).end();
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: "http://127.0.0.1:" + server.address().port + "/",
    stop: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }),
  };
}

async function waitFor(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    let value;
    try { value = await fn(); } catch (e) { if (Date.now() > end) throw e; }
    if (value) return value;
    if (Date.now() > end) throw new Error("Timed out waiting for " + what);
    await new Promise((r) => setTimeout(r, 25));
  }
}

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wordpass-test-"));
  const proc = spawn(findBrowser(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--use-mock-keychain", "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  const [port, wsPath] = await waitFor(() => {
    const lines = fs.readFileSync(portFile, "utf8").split("\n");
    return lines.length > 1 && lines;
  }, "browser start", 30000);
  const ws = new WebSocket("ws://127.0.0.1:" + port + wsPath);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (!msg.id) return listeners.forEach((fn) => fn(msg));
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  // Each page gets its own browser context, so storage never leaks between tests.
  // `init` is script source that runs before the app's own scripts.
  async function open(url, { init } = {}) {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId);
    const errors = [];
    const requests = [];
    const listener = (m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errors.push(m.params.entry.text);
      if (m.method === "Network.requestWillBeSent") requests.push(m.params.request.url);
    };
    listeners.add(listener);
    for (const domain of ["Page", "Runtime", "Log", "Network"]) await cdp(domain + ".enable");
    if (init) await cdp("Page.addScriptToEvaluateOnNewDocument", { source: init });

    async function evaluate(expression) {
      const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    }
    async function loaded() {
      await waitFor(() => evaluate("location.href !== 'about:blank' && document.readyState === 'complete'"), "page load");
    }
    const page = {
      errors, requests, evaluate, cdp,
      text: (elementId) => evaluate(`document.getElementById(${JSON.stringify(elementId)}).textContent`),
      waitFor: (expression) => waitFor(() => evaluate(expression), expression),
      async goto(to) { await cdp("Page.navigate", { url: to }); await loaded(); },
      async reload() {
        await evaluate("window.__old = true");
        await cdp("Page.reload");
        await waitFor(() => evaluate("!window.__old && document.readyState === 'complete'"), "reload");
      },
      // Set a control's value and fire the event the app listens for.
      set: (elementId, value, type = "change") => evaluate(`(() => {
        const el = document.getElementById(${JSON.stringify(elementId)});
        el[el.type === "checkbox" ? "checked" : "value"] = ${JSON.stringify(value)};
        el.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true }));
      })()`),
      click: (elementId) => evaluate(`document.getElementById(${JSON.stringify(elementId)}).click()`),
      async close() { listeners.delete(listener); await send("Target.disposeBrowserContext", { browserContextId }); },
    };
    await page.goto(url);
    return page;
  }

  async function close() {
    const exited = new Promise((r) => proc.once("exit", r));
    await send("Browser.close").catch(() => proc.kill());
    await exited;
    ws.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  return { open, close };
}

module.exports = { launch, serve };
