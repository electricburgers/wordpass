(function () {
  // A <meta> CSP can't set frame-ancestors and GitHub Pages can't send headers,
  // so refuse to run in a frame (clickjacking defense).
  if (window.top !== window.self) {
    document.body.textContent = "wordpass doesn't run inside a frame. Open it directly.";
    return;
  }

  const $ = (id) => document.getElementById(id);
  const MAX_PRESETS = 100;
  const KEY = "wordpass:options";
  const PKEY = "wordpass:presets";
  const OPEN_KEY = "wordpass:openPasswords";
  const LISTS = ["large", "short1", "short2", "fil", "large+fil"];
  const SEPS = ["period", "hyphen", "space", "comma", "semicolon", "numbers"];
  const defaults = {
    count: 4, separator: "numbers", trailingDigit: true,
    capsCount: 1, maxLen: 0, autoCopy: true,
    list: "large+fil", trailingSymbol: true,
  };
  const colors = { Weak: "--weak", Fair: "--fair", Good: "--good", Strong: "--strong", Excellent: "--excellent" };

  // Coerce untrusted input (localStorage) into a valid options object.
  function sanitize(o) {
    o = Object.assign({}, defaults, o || {});
    const count = Math.min(15, Math.max(3, Math.trunc(Number(o.count)) || 4));
    return {
      count,
      separator: SEPS.includes(o.separator) ? o.separator : defaults.separator,
      trailingDigit: !!o.trailingDigit,
      capsCount: Math.min(count, Math.max(0, Math.trunc(Number(o.capsCount)) || 0)),
      maxLen: [0, 5, 6, 7, 8].includes(Number(o.maxLen)) ? Number(o.maxLen) : 0,
      autoCopy: !!o.autoCopy,
      list: LISTS.includes(o.list) ? o.list : defaults.list,
      trailingSymbol: !!o.trailingSymbol,
    };
  }
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  let opts = sanitize(read(KEY, {}));
  // Presets: { name: options }. Null-prototype object so names like "__proto__" are safe.
  let presets = Object.assign(Object.create(null), read(PKEY, {}));
  for (const k of Object.keys(presets)) presets[k] = sanitize(presets[k]);
  const sameOpts = (a, b) => Object.keys(defaults).every((k) => a[k] === b[k]);

  const lists = { large: WORDS, short1: WORDS_SHORT1, short2: WORDS_SHORT2, fil: WORDS_FIL };
  const pools = {};
  let list = WORDS;

  function showStrength(fill, bits, label) {
    fill.style.width = Math.min(100, (bits / 120) * 100) + "%";
    fill.style.background = "var(" + colors[label] + ")";
  }

  function costText(bits) {
    const { fast, slow } = Gen.crackCost(bits);
    return "fast hash " + Gen.formatCost(fast) + " · slow hash " + Gen.formatCost(slow);
  }

  function renderCheck() {
    const { length, bits } = Gen.estimateBits($("check-input").value);
    const label = length ? Gen.strengthLabel(bits) : "";
    $("check-large").disabled = $("check-clear").disabled = !length;
    $("check-label").textContent = label;
    $("check-bits").textContent = length
      ? "· about " + Math.round(bits) + " bits of entropy · " + length + (length === 1 ? " character" : " characters")
      : "";
    showStrength($("check-bar-fill"), bits, label || "Weak");
    const byLength = Gen.lengthBits(length);
    const lengthLabel = length ? Gen.strengthLabel(byLength) : "";
    $("check-len-label").textContent = lengthLabel;
    $("check-len-bits").textContent = length ? "· about " + Math.round(byLength) + " bits by length" : "";
    $("check-cost").textContent = length ? "Average cost to crack: " + costText(byLength) : "";
    showStrength($("check-len-fill"), byLength, lengthLabel || "Weak");
  }

  // Offer a line break after each separator, so words split only if one can't fit.
  // <wbr> adds no characters, so the copied text is unchanged.
  function showPassword(el, text) {
    const parts = text.match(/\p{L}*\P{L}|\p{L}+/gu) || [];
    el.replaceChildren(...parts.flatMap((part) => [part, document.createElement("wbr")]));
  }

  function render() {
    const pool = pools[opts.list] || (pools[opts.list] = Gen.buildList(opts.list, lists));
    list = Gen.filterWords(pool, opts);
    const text = Gen.generate(list, opts);
    showPassword($("password"), text);
    showPassword($("mini-password"), text);
    const bits = Gen.entropyBits(list.length, opts);
    const label = Gen.strengthLabel(bits);
    $("strength-label").textContent = label;
    $("strength-bits").textContent = "· " + Math.round(bits) + " bits of entropy · " + $("password").textContent.length + " characters";
    showStrength($("bar-fill"), bits, label);
    $("cost").textContent = "Average cost to crack: " + costText(bits);
  }

  function syncControls() {
    $("count").value = opts.count;
    $("count-out").textContent = opts.count;
    opts.capsCount = Math.min(opts.capsCount, opts.count);
    $("caps").max = opts.count;
    $("caps").value = opts.capsCount;
    $("caps-out").textContent = opts.capsCount;
    $("digit").checked = opts.trailingDigit;
    $("maxlen").value = String(opts.maxLen);
    $("autocopy").checked = opts.autoCopy;
    $("sep").value = opts.separator;
    $("list").value = opts.list;
    $("symbol").checked = opts.trailingSymbol;
    selectPreset();
  }

  function syncPresets() {
    const sel = $("preset");
    const names = Object.keys(presets).sort((x, y) => x.localeCompare(y));
    sel.replaceChildren(new Option("Current settings", ""), ...names.map((n) => new Option(n, n)));
    const match = names.find((n) => sameOpts(presets[n], opts)) || "";
    selectPreset();
  }

  function selectPreset() {
    const match = Object.keys(presets)
      .filter((n) => sameOpts(presets[n], opts))
      .sort((x, y) => x.localeCompare(y))[0] || "";
    $("preset").value = match;
    $("preset-del").hidden = !match;
  }

  // anchor is the control being used. A longer or shorter password must not move
  // it out from under the finger, so scroll by however far it shifted.
  function change(patch, anchor) {
    // Auto-copy doesn't affect the password, so it alone keeps the current one.
    const regenerate = Object.keys(patch).some((k) => k !== "autoCopy" && patch[k] !== opts[k]);
    const top = () => anchor.getBoundingClientRect().top;
    const before = anchor ? top() : 0;
    const heightNow = () => $("password").getBoundingClientRect().height;
    const height = heightNow();
    Object.assign(opts, patch);
    write(KEY, opts);
    syncControls();
    if (!regenerate) return;
    $("password").style.minHeight = "";
    render();
    if (!anchor) return;
    // The page can't scroll above its top, so hold the height until release instead.
    const short = before - top() - window.scrollY;
    if (short > 0.5) $("password").style.minHeight = Math.min(height, heightNow() + short) + "px";
    window.scrollBy({ top: top() - before, behavior: "instant" });
  }
  for (const id of ["count", "caps"]) $(id).addEventListener("change", () => ($("password").style.minHeight = ""));

  $("count").addEventListener("input", (e) => change({ count: Number(e.target.value) }, e.target));
  $("caps").addEventListener("input", (e) => change({ capsCount: Number(e.target.value) }, e.target));
  $("digit").addEventListener("change", (e) => change({ trailingDigit: e.target.checked }, e.target));
  $("maxlen").addEventListener("change", (e) => change({ maxLen: Number(e.target.value) }, e.target));
  $("autocopy").addEventListener("change", (e) => change({ autoCopy: e.target.checked }, e.target));
  $("list").addEventListener("change", (e) => change({ list: e.target.value }, e.target));
  $("symbol").addEventListener("change", (e) => change({ trailingSymbol: e.target.checked }, e.target));
  $("sep").addEventListener("change", (e) => change({ separator: e.target.value }, e.target));

  $("preset").addEventListener("change", (e) => {
    const p = presets[e.target.value];
    if (p) change(p, e.target); else selectPreset();
  });
  const form = $("preset-form");
  function showForm(show) {
    form.hidden = !show;
    if (show) { $("preset-name").value = ""; $("preset-name").focus(); }
  }
  $("preset-save").addEventListener("click", () => showForm(form.hidden));
  $("preset-cancel").addEventListener("click", () => showForm(false));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("preset-name").value.trim();
    if (!name) return;
    if (!(name in presets) && Object.keys(presets).length >= MAX_PRESETS) return toast("Limit of " + MAX_PRESETS + " presets reached");
    presets[name] = Object.assign({}, opts);
    write(PKEY, presets);
    showForm(false);
    syncPresets();
  });
  $("preset-del").addEventListener("click", () => {
    delete presets[$("preset").value];
    write(PKEY, presets);
    syncPresets();
  });

  $("preset-export").addEventListener("click", () => {
    if (!Object.keys(presets).length) return toast("No presets to export");
    const blob = new Blob([JSON.stringify({ wordpass: 1, presets }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "wordpass-presets.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("preset-import").addEventListener("click", () => $("preset-file").click());
  $("preset-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || file.size > 1e6) return toast("Import failed");
    try {
      const data = JSON.parse(await file.text());
      const src = data && typeof data.presets === "object" && data.presets ? data.presets : data;
      let n = 0;
      for (const k of Object.keys(src)) {
        if (typeof src[k] !== "object" || !src[k] || !k.trim()) continue;
        const name = k.trim().slice(0, 30);
        if (!(name in presets) && Object.keys(presets).length >= MAX_PRESETS) continue;
        presets[name] = sanitize(src[k]);
        n++;
      }
      write(PKEY, presets);
      syncPresets();
      toast(n ? "Imported " + n + " preset" + (n > 1 ? "s" : "") : "No presets found");
    } catch (err) { toast("Import failed"); }
  });

  // Apple offers no public URL scheme for Passwords.app, so the link runs a
  // user-made Shortcut named "Open Passwords" (works on macOS, iOS, iPadOS).
  let openEnabled = false;
  try { openEnabled = localStorage.getItem(OPEN_KEY) === "1"; } catch (e) {}
  function syncOpen() {
    $("open-passwords").hidden = !openEnabled;
    $("enable-open").textContent = openEnabled ? "Disable Open Passwords link" : "Enable Open Passwords link";
  }
  $("enable-open").addEventListener("click", () => {
    openEnabled = !openEnabled;
    try { localStorage.setItem(OPEN_KEY, openEnabled ? "1" : "0"); } catch (e) {}
    syncOpen();
  });
  $("open-passwords").addEventListener("click", () => { copy(); });
  syncOpen();

  document.addEventListener("keydown", (e) => {
    // While Large type is open, N must not replace the password being typed.
    if ($("large").open) { if (e.key === "l" || e.key === "L") $("large").close(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
    if (e.key === "n" || e.key === "N") fresh($("regen"));
    else if (e.key === "c" || e.key === "C") copy();
    else if (e.key === "l" || e.key === "L") showLarge($("password").textContent);
  });

  // One numbered tile per character, for reading a password while typing it elsewhere.
  function showLarge(text) {
    const span = (cls, text) => Object.assign(document.createElement("span"), { className: cls, textContent: text });
    const chars = Array.from(text);
    $("large-chars").replaceChildren(...chars.map((c, i) => {
      const li = document.createElement("li");
      li.className = /\p{L}/u.test(c) ? "letter" : /\d/.test(c) ? "number" : "symbol";
      const char = span("char", c === " " ? "␣" : c);
      if (c === " ") char.setAttribute("aria-label", "space");
      li.append(char, span("pos", String(i + 1)));
      return li;
    }));
    $("large-length").textContent = chars.length + (chars.length === 1 ? " character" : " characters");
    $("large").showModal();
    keepAwake();
  }
  // Best effort: unsupported or refused (e.g. low battery) leaves normal screen sleep.
  let wakeLock = null;
  async function keepAwake() {
    if (!navigator.wakeLock || wakeLock || !$("large").open || document.hidden) return;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (!$("large").open || wakeLock) return void lock.release();
      wakeLock = lock;
      lock.addEventListener("release", () => { if (wakeLock === lock) wakeLock = null; });
    } catch (e) {}
  }
  function allowSleep() {
    if (wakeLock) wakeLock.release().catch(() => {});
    wakeLock = null;
  }
  // The browser drops the lock when the page is hidden; take it again on return.
  document.addEventListener("visibilitychange", keepAwake);
  $("large-open").addEventListener("click", () => showLarge($("password").textContent));
  $("check-large").addEventListener("click", () => showLarge($("check-input").value));
  $("large-close").addEventListener("click", () => $("large").close());
  // Leave no second copy of the password in the page once the view is closed.
  $("large").addEventListener("close", () => {
    if ($("large").open) return;
    $("large-chars").replaceChildren();
    allowSleep();
  });
  window.addEventListener("pagehide", () => $("large").close());


  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove("show"), 1800);
  }

  $("check-input").addEventListener("input", renderCheck);
  $("check-clear").addEventListener("click", () => { clearCheck(); $("check-input").focus(); });
  $("check-show").addEventListener("change", (e) => ($("check-input").type = e.target.checked ? "text" : "password"));
  // Don't keep the pasted password around once the section is closed or the page is left.
  function clearCheck() {
    $("check-input").value = "";
    $("check-input").type = "password";
    $("check-show").checked = false;
    renderCheck();
  }
  $("check").addEventListener("toggle", () => { if (!$("check").open) clearCheck(); });
  window.addEventListener("pagehide", clearCheck);

  async function copy() {
    const text = $("password").textContent;
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const range = document.createRange();
      range.selectNodeContents($("password"));
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
      ok = document.execCommand("copy");
    }
    toast(ok ? "Copied to clipboard" : "Copy failed. Select and copy manually.");
    const label = ok ? "Copied ✓" : "Copy failed";
    const buttons = [$("copy"), $("mini-copy")];
    for (const b of buttons) setLabel(b, label);
    clearTimeout(copy.t);
    copy.t = setTimeout(() => { for (const b of buttons) setLabel(b, "Copy"); }, 1500);
  }

  // Swap the label while it is faded out. The delay matches the CSS transition.
  function setLabel(button, text) {
    clearTimeout(button.swap);
    button.classList.toggle("fading", button.textContent !== text);
    if (button.textContent === text) return;
    button.swap = setTimeout(() => {
      button.textContent = text;
      button.classList.remove("fading");
    }, 150);
  }

  // Only a requested new password animates; changing a setting, e.g. dragging a
  // slider, would flicker. The text is in place at once, so it can be copied.
  function fresh(button) {
    render();
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: no-preference)").matches && document.body.animate) {
      for (const id of ["password", "mini-password"]) $(id).animate([{ opacity: 0 }, { opacity: 1 }], 200);
      button.querySelector(".spin").animate([{ transform: "rotate(0)" }, { transform: "rotate(360deg)" }], { duration: 350, easing: "ease-out" });
    }
    if (opts.autoCopy) copy();
  }
  for (const id of ["regen", "mini-regen"]) $(id).addEventListener("click", (e) => fresh(e.currentTarget));
  $("mini-copy").addEventListener("click", copy);
  $("copy").addEventListener("click", copy);
  $("password").addEventListener("click", copy);
  $("password").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); copy(); }
  });

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    // Hard refresh when a new version is found: the new worker re-downloads every
    // asset bypassing the HTTP cache, drops old caches, then the page reloads.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloading) return;
      reloading = true;
      location.reload();
    });
    const swUrl = window.trustedTypes
      ? window.trustedTypes.createPolicy("wordpass", { createScriptURL: () => "sw.js" }).createScriptURL("sw.js")
      : "sw.js";
    navigator.serviceWorker.register(swUrl, { updateViaCache: "none" }).then((reg) => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    }).catch(() => {});
  }

  // Compact result bar, shown once the full one has scrolled off the top.
  if (window.IntersectionObserver) {
    new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      $("mini").classList.toggle("show", !last.isIntersecting && last.boundingClientRect.top < 0);
    }).observe(document.querySelector(".output-wrap"));
  }
  // iOS Safari applies :active styles only when a touch listener exists.
  document.addEventListener("touchstart", () => {}, { passive: true });

  syncPresets();
  syncControls();
  render();
  // PWA home-screen shortcut (manifest "shortcuts"): ?copy=1 copies a fresh passphrase.
  const installed = navigator.standalone === true || !!(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  if (installed && new URLSearchParams(location.search).get("copy") === "1") {
    copy().then(() => history.replaceState(null, "", location.pathname));
  }
})();
