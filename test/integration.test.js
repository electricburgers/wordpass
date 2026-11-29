// Integration tests: the real app in headless Chromium, served over HTTP.
// Run: node --test test/integration.test.js
const { describe, test: nodeTest, before, after, afterEach } = require("node:test");
const assert = require("node:assert");
const { launch, serve } = require("./browser.js");

// Replace the system clipboard with a recorder so tests never touch the real one.
const CLIPBOARD = `window.__clip = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__clip.push(t); } } });`;
const PLAIN = `try { if (!localStorage.getItem("wordpass:options")) localStorage.setItem("wordpass:options", JSON.stringify({ separator: "period", list: "large", capsCount: 0, trailingDigit: false, trailingSymbol: false, autoCopy: false })); } catch (e) {}`;
// Per-test timeout so one hang can't cancel the rest of the suite.
const test = (name, fn) => nodeTest(name, { timeout: 20000 }, fn);
const XSS = '<img src=x onerror="window.__pwned=1">';

describe("wordpass in the browser", { timeout: 120000 }, () => {
  let browser, server, pages = [];
  before(async () => { server = await serve(); browser = await launch(); });
  after(async () => { await browser?.close(); await server?.stop(); });
  afterEach(async () => { for (const p of pages.splice(0)) await p.close(); });

  // Most tests start from plain saved options; "fresh" keeps the app's own defaults.
  async function open({ path = "", init = "", fresh = false } = {}) {
    const page = await browser.open(server.url + path, { init: CLIPBOARD + (fresh ? "" : PLAIN) + init });
    pages.push(page);
    return page;
  }
  const password = (p) => p.text("password");
  const words = async (p, sep = ".") => (await password(p)).split(sep);
  // Words from the default format: number separators, plus an optional trailing number and symbol.
  const numbered = async (p) => (await password(p)).split(/[^A-Za-z-]+/).filter(Boolean);

  test("loads with a four-word passphrase and no errors or CSP violations", async () => {
    const p = await open();
    assert.strictEqual((await words(p)).length, 4);
    assert.match(await p.text("strength-bits"), /52 bits of entropy/);
    await p.waitFor("navigator.serviceWorker.ready.then(() => true)");
    assert.deepStrictEqual(p.errors, []);
  });

  test("a first visit starts with the default settings", async () => {
    const p = await open({ fresh: true });
    const values = await p.evaluate(`["count", "list", "sep", "maxlen", "caps"].map((id) => document.getElementById(id).value)`);
    assert.deepStrictEqual(values, ["4", "large+fil", "numbers", "0", "1"]);
    const checked = await p.evaluate(`["digit", "symbol", "autocopy"].map((id) => document.getElementById(id).checked)`);
    assert.deepStrictEqual(checked, [true, true, true]);
    assert.match(await password(p), /^[A-Za-z-]+(\d[A-Za-z-]+){3}\d[!@#$%&*?=+]$/);
    assert.deepStrictEqual(await p.evaluate("window.__clip"), []);
    await p.click("regen");
    await p.waitFor("window.__clip.length === 1");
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

  test("number and symbol options apply together", async () => {
    const p = await open();
    await p.set("sep", "numbers");
    for (const id of ["digit", "symbol"]) await p.set(id, true);
    assert.match(await password(p), /^[a-z-]+(\d[a-z-]+){3}\d[!@#$%&*?=+]$/);
  });

  test("changing the word list changes the entropy shown", async () => {
    const p = await open();
    await p.set("list", "short1");
    assert.match(await p.text("strength-bits"), /41 bits/);
  });

  const scheme = (p, value) => p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
  const shown = `[document.documentElement.dataset.theme, getComputedStyle(document.documentElement).colorScheme, getComputedStyle(document.body).backgroundColor]`;
  const LIGHT = ["light", "light", "rgb(255, 255, 255)"];
  const DARK = ["dark", "dark", "rgb(11, 15, 23)"];
  const pick = (p, theme) => p.evaluate(`document.querySelector('input[name="theme"][value="${theme}"]').click()`);
  // A theme change crossfades, so it lands a frame after the click.
  const shows = (p, expected) => p.waitFor(`JSON.stringify(${shown}) === '${JSON.stringify(expected)}'`);
  // A section slides open, so its contents are usable a frame later.
  const openCheck = async (p) => {
    await p.evaluate(`document.getElementById("check").open = true`);
    await p.waitFor(`document.getElementById("check-input").checkVisibility()`);
  };
  const picked = (p) => p.evaluate(`document.querySelector('input[name="theme"]:checked').value`);

  test("the System theme follows the device, including later changes", async () => {
    const p = await open();
    assert.strictEqual(await picked(p), "system");
    for (const [value, expected] of [["dark", DARK], ["light", LIGHT], ["dark", DARK]]) {
      await scheme(p, value);
      await p.waitFor(`document.documentElement.dataset.theme === "${value}"`);
      assert.deepStrictEqual(await p.evaluate(shown), expected);
    }
    assert.deepStrictEqual(p.errors, []);
  });

  test("a chosen theme overrides the device, persists, and keeps the password", async () => {
    const p = await open();
    const first = await password(p);
    for (const [theme, device, expected] of [["dark", "light", DARK], ["light", "dark", LIGHT]]) {
      await scheme(p, device);
      await pick(p, theme);
      await shows(p, expected);
    }
    assert.strictEqual(await password(p), first);
    await p.reload();
    assert.strictEqual(await picked(p), "light");
    assert.deepStrictEqual(await p.evaluate(shown), LIGHT);
    await pick(p, "system");
    await shows(p, DARK);
    assert.deepStrictEqual(p.errors, []);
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
    const parts = await numbered(p);
    assert.strictEqual(parts.length, 4);
    assert.strictEqual(parts.filter((w) => w === w.toUpperCase()).length, 2);
    assert.deepStrictEqual(p.errors, []);
  });

  test("still works when browser storage is blocked", async () => {
    const p = await open({ init: `Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } });` });
    assert.strictEqual((await numbered(p)).length, 4);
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

  test("Large type numbers every character and is cleared on close", async () => {
    const p = await open({ fresh: true });
    const secret = await password(p);
    const tiles = (cls) => p.evaluate(`Array.from(document.querySelectorAll("#large-chars .${cls}"), (e) => e.textContent)`);
    await p.click("large-open");
    assert.strictEqual(await p.evaluate(`document.getElementById("large").open`), true);
    assert.strictEqual((await tiles("char")).join(""), secret);
    assert.deepStrictEqual(await tiles("pos"), Array.from(secret, (_, i) => String(i + 1)));
    assert.strictEqual(await p.text("large-length"), secret.length + " characters");
    // N must not swap the password while it is being typed elsewhere.
    await p.evaluate(`document.getElementById("large").dispatchEvent(new KeyboardEvent("keydown", { key: "n", bubbles: true }))`);
    assert.strictEqual(await password(p), secret);
    await p.click("large-close");
    await p.waitFor(`!document.getElementById("large").open && !document.querySelector("#large-chars li")`);
    assert.deepStrictEqual(p.errors, []);
  });

  test("Large type marks spaces visibly", async () => {
    const p = await open();
    await p.set("sep", "space");
    await p.click("large-open");
    assert.strictEqual(await p.evaluate(`document.querySelectorAll('#large-chars [aria-label="space"]').length`), 3);
  });

  const phone = async (p, width, height) => {
    await p.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await p.cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await p.reload();
  };

  test("the slider stays put while the password grows and shrinks", async () => {
    for (const [width, height] of [[320, 568], [390, 844]]) {
      const p = await open({ fresh: true });
      await phone(p, width, height);
      for (const scroll of [0, 300]) {
        await p.set("count", "4", "change");
        await p.evaluate(`window.scrollTo(0, ${scroll})`);
        const top = () => p.evaluate(`document.getElementById("count").getBoundingClientRect().top`);
        const start = await top();
        for (const n of ["15", "3", "9"]) {
          await p.set("count", n, "input");
          assert(Math.abs((await top()) - start) <= 1, `${width}px, scroll ${scroll}, ${n} words: ${start} -> ${await top()}`);
        }
      }
    }
  });

  test("line-break hints add no characters to the password", async () => {
    const p = await open({ fresh: true });
    assert(await p.evaluate(`document.querySelectorAll("#password wbr").length >= 4`));
    await p.click("copy");
    await p.waitFor("window.__clip.length === 1");
    assert.deepStrictEqual(await p.evaluate("window.__clip"), [await password(p)]);
  });

  test("turning auto-copy on or off keeps the password", async () => {
    const p = await open();
    const first = await password(p);
    for (const on of [true, false]) {
      await p.set("autocopy", on);
      assert.strictEqual(await password(p), first);
    }
  });

  test("the compact bar appears only after the result scrolls away", async () => {
    const p = await open();
    await phone(p, 390, 600);
    const visibility = `getComputedStyle(document.getElementById("mini")).visibility`;
    const hidden = `${visibility} === "hidden"`;
    const duration = `getComputedStyle(document.getElementById("mini")).transitionDuration`;
    assert.strictEqual(await p.evaluate(visibility), "hidden");
    await p.evaluate("window.scrollTo(0, document.body.scrollHeight)");
    await p.waitFor(`${visibility} === "visible" && document.getElementById("mini").getBoundingClientRect().top === 0`);
    assert.match(await p.evaluate(duration), /0\.3s/);
    await p.click("mini-regen");
    assert.strictEqual(await p.text("mini-password"), await password(p));
    await p.evaluate("window.scrollTo(0, 0)");
    // Still visible while it slides out, then hidden once it is off screen.
    await p.waitFor(`!document.getElementById("mini").classList.contains("show")`);
    assert.strictEqual(await p.evaluate(visibility), "visible");
    await p.waitFor(hidden);
    assert(await p.evaluate(`document.getElementById("mini").getBoundingClientRect().bottom < 0`));
    await p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    assert.strictEqual(await p.evaluate(duration), "0s");
  });

  test("each slider shows its value beside it", async () => {
    const p = await open();
    for (const id of ["count", "caps"]) {
      assert(await p.evaluate(`(() => { const a = document.getElementById("${id}").getBoundingClientRect(), b = document.getElementById("${id}-out").getBoundingClientRect(); return b.left >= a.right && b.top < a.bottom && b.bottom > a.top; })()`), id);
    }
  });

  test("touch controls are at least 44px tall", async () => {
    const p = await open();
    await phone(p, 390, 844);
    await p.evaluate(`document.getElementById("more").open = true`);
    await p.click("preset-save");
    const small = await p.evaluate(`Array.from(document.querySelectorAll("button, select, input, summary"))
      .map((e) => [e.id || e.textContent, e.getBoundingClientRect().height]).filter(([, h]) => h > 0 && h < 43.9)`);
    assert.deepStrictEqual(small, []);
  });

  test("the main options sit in three columns when wide and one on a phone", async () => {
    const p = await open();
    for (const [width, height, columns] of [[1280, 800, 3], [844, 390, 3], [390, 844, 1]]) {
      await phone(p, width, height);
      assert.strictEqual(await p.evaluate(`getComputedStyle(document.querySelector(".essentials")).gridTemplateColumns.split(" ").length`), columns, width + "px");
      await p.evaluate(`document.getElementById("more").open = true`);
      assert.strictEqual(await p.evaluate("document.documentElement.scrollWidth <= innerWidth"), true, width + "px");
    }
  });

  test("only the main options show until More options is opened", async () => {
    const p = await open();
    const visible = () => p.evaluate(`["count", "sep", "caps", "list", "maxlen", "digit", "symbol", "autocopy", "preset"].filter((id) => document.getElementById(id).checkVisibility())`);
    assert.deepStrictEqual(await visible(), ["count", "sep", "caps"]);
    await p.evaluate(`document.querySelector("#more summary").click()`);
    await p.waitFor(`document.getElementById("preset").checkVisibility()`);
    assert.strictEqual((await visible()).length, 9);
  });

  test("Large type keeps the screen awake only while open", async () => {
    const p = await open({ init: `window.__locks = []; Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { const lock = new EventTarget(); lock.released = false; lock.release = async () => { lock.released = true; }; window.__locks.push(lock); return lock; } } });` });
    await p.click("large-open");
    await p.waitFor("window.__locks.length === 1");
    await p.click("large-close");
    await p.waitFor("window.__locks[0].released");
    assert.deepStrictEqual(p.errors, []);
  });

  test("saving by hand stops at 100 presets but can still overwrite one", async () => {
    const p = await open({ init: `localStorage.setItem("wordpass:presets", JSON.stringify(Object.fromEntries(Array.from({ length: 100 }, (_, i) => ["p" + i, { count: 5 }]))));` });
    const save = (name) => p.evaluate(`document.getElementById("preset-name").value = "${name}"; document.getElementById("preset-form").requestSubmit()`);
    const saved = () => p.evaluate(`JSON.parse(localStorage.getItem("wordpass:presets"))`);
    await p.click("preset-save");
    await save("one more");
    assert.match(await p.text("toast"), /Limit of 100/);
    await save("p0");
    assert.strictEqual(Object.keys(await saved()).length, 100);
    assert.strictEqual((await saved()).p0.count, 4);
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
    assert.strictEqual((await numbered(p)).length, 9);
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
    await openCheck(p);
    await p.evaluate(`document.getElementById("check-input").focus()`);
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

  test("cost to crack uses entropy for passphrases and length for checked passwords", async () => {
    const p = await open();
    assert.match(await p.text("cost"), /^Average cost to crack: fast hash .+ · slow hash .+$/);
    await p.evaluate(`document.getElementById("check").open = true`);
    await p.set("check-input", "abcdefgh", "input");
    assert.strictEqual(await p.text("check-len-bits"), "· about 38 bits by length");
    assert.strictEqual(await p.text("check-cost"), "Average cost to crack: fast hash under 1¢ · slow hash $1.8 thousand");
    // Same length, more character types: the length-only figures must not change.
    await p.set("check-input", "Tr0ub4&3", "input");
    assert.strictEqual(await p.text("check-len-bits"), "· about 38 bits by length");
    await p.click("check-clear");
    assert.strictEqual(await p.evaluate(`["check-len-label", "check-len-bits", "check-cost"].map((id) => document.getElementById(id).textContent).join("")`), "");
  });

  test("Clear empties the checked password, masks it, and keeps focus on the field", async () => {
    const p = await open();
    const state = () => p.evaluate(`(() => { const $ = (id) => document.getElementById(id); return [$("check-input").value, $("check-input").type, $("check-bits").textContent, $("check-clear").disabled, $("check-large").disabled]; })()`);
    assert.deepStrictEqual(await state(), ["", "password", "", true, true]);
    await openCheck(p);
    await p.set("check-input", "hunter2", "input");
    await p.set("check-show", true);
    await p.click("check-clear");
    assert.deepStrictEqual(await state(), ["", "password", "", true, true]);
    assert.strictEqual(await p.evaluate("document.activeElement.id"), "check-input");
  });

  test("Large type shows a pasted password and is cleared on close", async () => {
    const p = await open();
    const disabled = () => p.evaluate(`document.getElementById("check-large").disabled`);
    assert.strictEqual(await disabled(), true);
    await p.evaluate(`document.getElementById("check").open = true`);
    await p.set("check-input", "Tr0ub4dor&3", "input");
    assert.strictEqual(await disabled(), false);
    await p.click("check-large");
    assert.strictEqual(await p.evaluate(`Array.from(document.querySelectorAll("#large-chars .char"), (e) => e.textContent).join("")`), "Tr0ub4dor&3");
    assert.strictEqual(await p.text("large-length"), "11 characters");
    await p.click("large-close");
    await p.waitFor(`!document.getElementById("large").open && !document.querySelector("#large-chars li")`);
    assert.deepStrictEqual(p.errors, []);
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
