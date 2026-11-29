// Unit tests: pure logic in gen.js and the word lists. Run: node --test test/unit.test.js
const { test } = require("node:test");
const assert = require("node:assert");
const G = require("../gen.js");
const LARGE = require("../words.js");
const SHORT1 = require("../words-short1.js");
const SHORT2 = require("../words-short2.js");
const FIL = require("../words-fil.js");

const crypto = require("node:crypto").webcrypto;
// Deterministic RNG that returns the given 32-bit values in order.
const script = (...values) => {
  const rng = { calls: 0, getRandomValues(buf) { assert(rng.calls < values.length, "rng exhausted"); buf[0] = values[rng.calls++]; return buf; } };
  return rng;
};
const gen = (opts, words = ["aa"]) => G.generate(words, { count: 4, separator: "period", ...opts }, crypto);
const bits = (opts, size = 7776) => G.entropyBits(size, { count: 4, separator: "period", ...opts });
const near = (a, b) => assert(Math.abs(a - b) < 1e-9, a + " != " + b);

test("randInt reduces an accepted value modulo max", () => {
  assert.strictEqual(G.randInt(10, script(1234567)), 7);
});

test("randInt rejects values in the biased tail and draws again", () => {
  const limit = Math.floor(2 ** 32 / 10) * 10;
  const rng = script(0xffffffff, limit, limit - 1);
  assert.strictEqual(G.randInt(10, rng), 9);
  assert.strictEqual(rng.calls, 3);
});

test("randInt accepts the smallest and largest valid ranges", () => {
  assert.strictEqual(G.randInt(1, script(99)), 0);
  assert.strictEqual(G.randInt(2 ** 32, script(0xffffffff)), 0xffffffff);
});

test("randInt throws on an invalid range", () => {
  for (const max of [0, -1, 1.5, NaN, Infinity, 2 ** 32 + 1, undefined]) {
    assert.throws(() => G.randInt(max, crypto), RangeError, String(max));
  }
});

test("randInt is roughly uniform", () => {
  const seen = new Array(6).fill(0);
  for (let i = 0; i < 60000; i++) seen[G.randInt(6, crypto)]++;
  assert(seen.every((n) => Math.abs(n - 10000) < 600), String(seen));
});

test("generate never uses Math.random", (t) => {
  const spy = t.mock.method(Math, "random", () => { throw new Error("Math.random used"); });
  gen({ separator: "numbers", capsCount: 2, trailingDigit: true, trailingSymbol: true }, LARGE);
  assert.strictEqual(spy.mock.callCount(), 0);
});

test("generate refuses an empty word list instead of returning a blank password", () => {
  assert.throws(() => gen({}, []), RangeError);
});

test("generate joins words with each fixed separator", () => {
  for (const [separator, ch] of Object.entries({ period: ".", hyphen: "-", space: " ", comma: ",", semicolon: ";" })) {
    assert.strictEqual(gen({ separator, count: 3 }), ["aa", "aa", "aa"].join(ch));
  }
});

test("generate falls back to periods for an unknown separator", () => {
  assert.strictEqual(gen({ separator: "<script>", count: 3 }), "aa.aa.aa");
});

test("number separators put one digit between words", () => {
  assert.match(gen({ separator: "numbers" }), /^aa(\daa){3}$/);
});

test("trailing digit and symbol are appended in that order", () => {
  assert.match(gen({ count: 3, trailingDigit: true, trailingSymbol: true }), /^aa\.aa\.aa\d[!@#$%&*?=+]$/);
});

test("easy-read mode never emits 0 or 1", () => {
  for (let i = 0; i < 500; i++) assert.doesNotMatch(gen({ separator: "numbers", trailingDigit: true, easyRead: true }), /[01]/);
});

test("ALL CAPS applies to exactly the requested number of words", () => {
  for (let k = 0; k <= 15; k++) {
    assert.strictEqual(gen({ count: 15, capsCount: k, separator: "space" }).split(" ").filter((w) => w === "AA").length, k);
  }
});

test("ALL CAPS count is capped at the word count", () => {
  assert.strictEqual(gen({ count: 3, capsCount: 99 }), "AA.AA.AA");
});

test("entropy of plain words is count times log2 of the pool size", () => {
  near(bits({}), 4 * Math.log2(7776));
});

test("entropy counts random digits, using 8 choices in easy-read mode", () => {
  near(bits({ separator: "numbers", trailingDigit: true }) - bits({}), 4 * Math.log2(10));
  near(bits({ separator: "numbers", trailingDigit: true, easyRead: true }) - bits({}), 12);
});

test("entropy counts the symbol and random caps positions", () => {
  near(bits({ trailingSymbol: true }) - bits({}), Math.log2(G.SYMBOLS.length));
  near(bits({ capsCount: 2 }) - bits({}), Math.log2(6));
});

test("entropy gains nothing when every word is capitalized", () => {
  near(bits({ capsCount: 4 }), bits({}));
});

test("strength labels change exactly at 40, 60, 80, and 100 bits", () => {
  const got = [0, 39.99, 40, 59.99, 60, 79.99, 80, 99.99, 100].map(G.strengthLabel);
  assert.deepStrictEqual(got, ["Weak", "Weak", "Fair", "Fair", "Good", "Good", "Strong", "Strong", "Excellent"]);
});

test("filterWords applies the length cap and drops hyphenated words for hyphen separators", () => {
  assert.deepStrictEqual(G.filterWords(["a-b", "abc", "abcdef"], { maxLen: 3, separator: "period" }), ["a-b", "abc"]);
  assert.deepStrictEqual(G.filterWords(["a-b", "abc", "abcdef"], { separator: "hyphen" }), ["abc", "abcdef"]);
});

test("buildList de-duplicates combined lists so entropy is not overstated", () => {
  assert.deepStrictEqual(G.buildList("large+fil", { large: ["a", "b"], fil: ["b", "c"] }), ["a", "b", "c"]);
  assert.deepStrictEqual(G.buildList("__proto__", { large: ["a"] }), ["a"]);
});

test("estimateBits uses the size of each character class present", () => {
  for (const [pw, pool] of [["abcd", 26], ["ABCD", 26], ["1234", 10], ["!?  ", 33], ["aB3!", 95]]) {
    near(G.estimateBits(pw).bits, 4 * Math.log2(pool));
  }
});

test("estimateBits counts Unicode code points and handles empty input", () => {
  assert.deepStrictEqual(G.estimateBits(""), { length: 0, bits: 0 });
  assert.strictEqual(G.estimateBits("\u{1F600}\u{1F511}a").length, 3);
});

test("EFF lists have the published sizes, with no duplicates", () => {
  for (const [list, size] of [[LARGE, 7776], [SHORT1, 1296], [SHORT2, 1296]]) {
    assert.strictEqual(list.length, size);
    assert.strictEqual(new Set(list).size, size);
  }
  assert.strictEqual(new Set(SHORT2.map((w) => w.slice(0, 3))).size, 1296, "short #2 has unique 3-letter prefixes");
});

test("every list holds only unique lowercase words, with no markup or spaces", () => {
  for (const list of [LARGE, SHORT1, SHORT2, FIL]) {
    assert(list.every((w) => /^[a-z]+(-[a-z]+)*$/.test(w)));
    assert.strictEqual(new Set(list).size, list.length);
  }
});

test("crackCost is the average GPU rental to search half of 2^bits", () => {
  const { fast, slow } = G.crackCost(70);
  near(fast / ((2 ** 69 / 340e9 / 3600) * 0.6), 1);
  near(slow / fast / (340e9 / 9500), 1);
  near(G.lengthBits(8), 8 * Math.log2(26));
});

test("formatCost reads naturally from fractions of a cent to huge sums", () => {
  const cases = [[0.001, "under 1¢"], [1.625, "$1.63"], [23.4, "$23"], [999.9, "$1 thousand"], [1829, "$1.8 thousand"], [999999, "$1 million"], [1.04e13, "$10 trillion"], [1e15, "over $1,000 trillion"], [Infinity, "over $1,000 trillion"]];
  for (const [d, text] of cases) assert.strictEqual(G.formatCost(d), text);
});
