// Integration tests: the real app in headless Chromium, served over HTTP.
// Run: node --test test/integration.test.js
const { describe, test: nodeTest, before, after, afterEach } = require("node:test");
const assert = require("node:assert");
const { launch, serve } = require("./browser.js");

// Replace the system clipboard with a recorder so tests never touch the real one.
const CLIPBOARD = `window.__clip = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__clip.push(t); } } });`;
// Per-test timeout so one hang can't cancel the rest of the suite.
const test = (name, fn) => nodeTest(name, { timeout: 20000 }, fn);
const XSS = '<img src=x onerror="window.__pwned=1">';

describe("wordpass in the browser", { timeout: 120000 }, () => {
  let browser, server, pages = [];
  before(async () => { server = await serve(); browser = await launch(); });
  after(async () => { await browser?.close(); await server?.stop(); });
  afterEach(async () => { for (const p of pages.splice(0)) await p.close(); });

  async function open({ path = "", init = "" } = {}) {
    const page = await browser.open(server.url + path, { init: CLIPBOARD + init });
    pages.push(page);
    return page;
  }
  const password = (p) => p.text("password");
  const words = async (p, sep = ".") => (await password(p)).split(sep);

  test("loads with a four-word passphrase and no errors or CSP violations", async () => {
    const p = await open();
    assert.strictEqual((await words(p)).length, 4);
    assert.match(await p.text("strength-bits"), /52 bits of entropy/);
    await p.waitFor("navigator.serviceWorker.ready.then(() => true)");
    assert.deepStrictEqual(p.errors, []);
  });

  test("CSP blocks injected inline script", async () => {
    const p = await open();
    await p.evaluate(`(() => { const s = document.createElement("script"); try { s.textContent = "window.__pwned = 1"; } catch (e) {} document.body.append(s); })()`);
    assert.strictEqual(await p.evaluate("window.__pwned === undefined"), true);
  });

  test("Trusted Types blocks string-to-HTML injection", async () => {
    const p = await open();
    await assert.rejects(p.evaluate(`document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(XSS)})`), /TrustedHTML/);
  });

  test("CSP blocks network connections, so a password cannot be sent out", async () => {
    const p = await open();
    const result = await p.evaluate(`new Promise((done) => {
      document.addEventListener("securitypolicyviolation", (e) => done(e.effectiveDirective), { once: true });
      fetch("https://example.invalid/?p=secret").catch(() => {});
      setTimeout(() => done("not blocked"), 3000);
    })`);
    assert.strictEqual(result, "connect-src");
  });

  test("all requests stay on the app's own origin", async () => {
    const p = await open();
    await p.click("regen");
    assert(p.requests.length > 5);
    assert.deepStrictEqual(p.requests.filter((u) => !u.startsWith(server.url) && !u.startsWith("data:")), []);
  });

  test("refuses to run inside a frame", async () => {
    const p = await open({ path: "__frame" });
    await p.waitFor(`document.querySelector("iframe").contentDocument?.body?.textContent.includes("inside a frame")`);
    assert.strictEqual(await p.evaluate(`document.querySelector("iframe").contentDocument.getElementById("password")`), null);
  });

  test("New produces a different passphrase", async () => {
    const p = await open();
    const first = await password(p);
    await p.click("regen");
    assert.notStrictEqual(await password(p), first);
    assert.deepStrictEqual(await p.evaluate("window.__clip"), []);
  });

  test("word count and separator controls change the passphrase", async () => {
    const p = await open();
    await p.set("count", "7", "input");
    await p.set("sep", "space");
    assert.strictEqual((await words(p, " ")).length, 7);
  });

  test("number, symbol, and easy-read options apply together", async () => {
    const p = await open();
    await p.set("sep", "numbers");
    for (const id of ["digit", "symbol", "easy"]) await p.set(id, true);
    assert.match(await password(p), /^[a-z-]+([2-9][a-z-]+){3}[2-9][!@#$%&*?=+]$/);
  });

  test("changing the word list changes the entropy shown", async () => {
    const p = await open();
    await p.set("list", "short1");
    assert.match(await p.text("strength-bits"), /41 bits/);
  });

  test("options survive a reload but passwords are never stored", async () => {
    const p = await open();
    await p.set("count", "6", "input");
    const secret = await password(p);
    await p.reload();
    assert.strictEqual((await words(p)).length, 6);
    const stored = await p.evaluate("JSON.stringify([localStorage, sessionStorage]) + document.cookie");
    assert(!stored.includes(secret));
  });

  test("corrupt or hostile stored options fall back to safe values", async () => {
    const p = await open({ init: `localStorage.setItem("wordpass:options", JSON.stringify({ count: 4.5, capsCount: 2.5, separator: "<b>", list: "__proto__", maxLen: 1 }));` });
    const parts = await words(p);
    assert.strictEqual(parts.length, 4);
    assert.strictEqual(parts.filter((w) => w === w.toUpperCase()).length, 2);
    assert.deepStrictEqual(p.errors, []);
  });

  test("still works when browser storage is blocked", async () => {
    const p = await open({ init: `Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } });` });
    assert.strictEqual((await words(p)).length, 4);
    await p.click("enable-open");
    assert.strictEqual(await p.evaluate(`document.getElementById("open-passwords").hidden`), false);
    assert.deepStrictEqual(p.errors, []);
  });

  test("Copy writes exactly the shown passphrase to the clipboard", async () => {
    const p = await open();
    await p.click("copy");
    await p.waitFor("window.__clip.length === 1");
    assert.deepStrictEqual(await p.evaluate("window.__clip"), [await password(p)]);
  });

  test("a failed copy is reported as a failure", async () => {
    const p = await open({ init: `navigator.clipboard.writeText = async () => { throw new Error("denied"); }; document.execCommand = () => false;` });
    await p.click("copy");
    await p.waitFor(`document.getElementById("copy").textContent === "Copy failed"`);
    assert.match(await p.text("toast"), /Copy failed/);
  });

  test("a saved preset persists and can be reapplied and deleted", async () => {
    const p = await open();
    await p.set("count", "8", "input");
    await p.click("preset-save");
    await p.evaluate(`document.getElementById("preset-name").value = "long"; document.getElementById("preset-form").requestSubmit()`);
    await p.reload();
    await p.set("count", "3", "input");
    await p.set("preset", "long");
    assert.strictEqual((await words(p)).length, 8);
    await p.click("preset-del");
    assert.strictEqual(await p.evaluate(`localStorage.getItem("wordpass:presets")`), "{}");
  });

  const importFile = (p, content) => p.evaluate(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(content)}], "presets.json", { type: "application/json" }));
    const input = document.getElementById("preset-file");
    input.files = dt.files;
    input.dispatchEvent(new Event("change"));
  })()`);

  test("imported presets with markup or prototype names stay inert", async () => {
    const p = await open();
    await importFile(p, `{"presets":{${JSON.stringify(XSS.slice(0, 30))}:{"count":5},"__proto__":{"count":9,"separator":"evil"}}}`);
    await p.waitFor(`document.getElementById("toast").textContent.startsWith("Imported 2")`);
    assert.strictEqual(await p.evaluate(`document.querySelectorAll("img").length`), 0);
    assert.strictEqual(await p.evaluate(`({}).count === undefined && window.__pwned === undefined`), true);
    await p.set("preset", "__proto__");
    assert.strictEqual((await words(p)).length, 9);
  });

  test("invalid and oversized imports are rejected", async () => {
    const p = await open();
    for (const bad of ["not json", "null", " ".repeat(1000001)]) {
      await p.evaluate(`document.getElementById("toast").textContent = ""`);
      await importFile(p, bad);
      await p.waitFor(`document.getElementById("toast").textContent === "Import failed"`);
    }
    assert.strictEqual(await p.evaluate(`document.getElementById("preset").options.length`), 1);
  });

  test("import stops at 100 presets", async () => {
    const p = await open();
    const many = Object.fromEntries(Array.from({ length: 250 }, (_, i) => ["p" + i, { count: 4 }]));
    await importFile(p, JSON.stringify({ presets: many }));
    await p.waitFor(`document.getElementById("toast").textContent === "Imported 100 presets"`);
    assert.strictEqual(await p.evaluate(`Object.keys(JSON.parse(localStorage.getItem("wordpass:presets"))).length`), 100);
  });

  test("checking a pasted password shows length and entropy without saving or sending it", async () => {
    const p = await open();
    await p.evaluate(`document.getElementById("check").open = true; document.getElementById("check-input").focus()`);
    const before = p.requests.length;
    await p.cdp("Input.insertText", { text: "Tr0ub4dor&3" });
    assert.strictEqual(await p.text("check-bits"), "· about 72 bits of entropy · 11 characters");
    assert.strictEqual(p.requests.length, before);
    assert(!(await p.evaluate("JSON.stringify([localStorage, sessionStorage]) + location.href")).includes("Tr0ub4dor"));
  });

  test("the checked password is masked until asked, then cleared on close", async () => {
    const p = await open();
    const type = () => p.evaluate(`document.getElementById("check-input").type`);
    assert.strictEqual(await type(), "password");
    await p.evaluate(`document.getElementById("check").open = true`);
    await p.set("check-input", "hunter2", "input");
    await p.set("check-show", true);
    assert.strictEqual(await type(), "text");
    await p.evaluate(`new Promise((done) => { const d = document.getElementById("check"); d.addEventListener("toggle", () => done(), { once: true }); d.open = false; })`);
    assert.strictEqual(await type(), "password");
    assert.strictEqual(await p.evaluate(`document.getElementById("check-input").value + document.getElementById("check-bits").textContent`), "");
  });

  test("leaving the page clears the checked password", async () => {
    const p = await open();
    await p.set("check-input", "hunter2", "input");
    await p.evaluate(`window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
    assert.strictEqual(await p.evaluate(`document.getElementById("check-input").value`), "");
  });

  test("a ?copy=1 link in a normal tab does not touch the clipboard", async () => {
    const p = await open({ path: "?copy=1" });
    assert.deepStrictEqual(await p.evaluate("window.__clip"), []);
  });

  test("the installed app's ?copy=1 shortcut copies and cleans the URL", async () => {
    const p = await open({ path: "?copy=1", init: `Object.defineProperty(navigator, "standalone", { value: true });` });
    await p.waitFor("window.__clip.length === 1 && location.search === ''");
  });

  test("works offline and leaves other apps' caches on the origin alone", async () => {
    // Seed caches before the app registers its worker: another app's, with a
    // poisoned copy of app.js, and an outdated one of ours.
    const p = await open({ path: "manifest.webmanifest" });
    await p.evaluate(`(async () => {
      const other = await caches.open("other-app");
      await other.put("/app.js", new Response("window.__pwned = 1", { headers: { "content-type": "text/javascript" } }));
      await caches.open("wordpass-v0.0.1");
    })()`);
    await p.goto(server.url);
    await p.waitFor("navigator.serviceWorker.ready.then((r) => r.active.state === 'activated' && !!navigator.serviceWorker.controller)");
    const keys = await p.evaluate("caches.keys()");
    assert(keys.includes("other-app"), "other app's cache was deleted");
    assert(!keys.includes("wordpass-v0.0.1"), "old cache was kept");
    await server.stop();
    try {
      for (const url of [server.url, server.url + "?copy=1"]) {
        await p.goto(url);
        await p.waitFor("document.getElementById('password')?.textContent.split('.').length === 4");
      }
      assert.strictEqual(await p.evaluate("window.__pwned === undefined"), true);
    } finally {
      server = await serve();
    }
  });
});
