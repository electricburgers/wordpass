# wordpass

A simple, private, 1Password-style passphrase generator. It builds passwords from random full English words, like `cactus.lunar.pebble.orbit`.

**Live:** https://electricburgers.github.io/wordpass/

See [docs/plan.md](docs/plan.md) for the web design, [docs/ios-plan.md](docs/ios-plan.md) for the planned SwiftUI app, and [docs/CHANGELOG.md](docs/CHANGELOG.md) for releases.

## Features

- Random full English words (EFF Large Wordlist, 7,776 words)
- Separator choice: periods, hyphens, spaces, commas, or random numbers
- Adjustable number of words
- Choose how many words are randomly ALL CAPS
- Optional capitalization and trailing digit
- word-length filter (up to 5-8 letters), bundled Inter font (OFL)
- Installable offline PWA, optional auto-copy on New
- One-tap copy: tap the password or the Copy button, then paste into Apple Passwords or any app
- Strength meter based on entropy in bits
- One-click copy
- Light, dark, or system theme, switched from the top right
- The main options stay on screen; the rest are under "More options"
- Large type view: each character shown big with its position number, for typing into another machine
- Check an existing password: character count, an upper-bound entropy estimate, a length-only estimate with cost to crack, and Large type view
- 100% client-side: nothing is sent, stored, or logged

## How it works

Words are picked with `crypto.getRandomValues` using rejection sampling, so every word is equally likely and there is no modulo bias. Strength is calculated as:

```
bits = words * log2(7776)
     + (numeric separators ? (words - 1) * log2(10) : 0)
     + (trailing digit ? log2(10) : 0)
     + log2(C(words, capsCount))
```

For example, 4 words is about 51.7 bits, and 6 words is about 77.5 bits. Strength assumes an attacker knows the method and the word list.

The cost to crack is the average GPU rental to search half of the 2^bits possibilities against a stolen hash: one RTX 5090 at $0.60 an hour (November 2026), with NTLM as the fast hash (340 billion guesses a second) and bcrypt cost 10 as the slow one (about 9,500). "Check a password" also shows a length-only figure, length * log2(26), as if every character were a random lowercase letter. It overrates words and patterns.

## Run locally

No build step. Open `index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8000
```

## Test

```sh
node test.js                          # original checks
node --test test/unit.test.js         # 26 unit tests
node --test test/integration.test.js  # 43 browser tests
```

The browser tests need Node 22 or later and Chromium or Google Chrome (set `CHROME_PATH` if it isn't found). They use no dependencies and don't touch your system clipboard.

## Security

- A Content Security Policy in `index.html` allows only this app's own files and blocks network connections from the page. The app also refuses to run in a frame.
- GitHub Pages can't send custom headers, so header-only protections such as CSP `frame-ancestors` aren't available. The frame check is a script-based substitute.
- Project sites under one `github.io` account share an origin, so any of them can read this app's saved options and presets, or change its caches. Passwords are never saved. A custom domain used only for wordpass would isolate it.
- Copied passwords stay on the clipboard until something replaces them.

## Release timestamp

A pre-commit hook stamps the About section of `index.html` with the commit time. Enable it once per clone:

```sh
git config core.hooksPath .githooks
```

## Deploy

Hosted with GitHub Pages from the `main` branch, root folder.

## Credits

Font (bundled, SIL OFL 1.1): [Inter](https://rsms.me/inter/). License texts are in `fonts/`.

Word list: [EFF Large Wordlist](https://www.eff.org/deeplinks/2016/07/new-wordlists-random-passphrases) by the Electronic Frontier Foundation, licensed [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/).

## License

MIT (code). Word list under its own license above.
