# Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.19.0] - 2026-11-29
### Added
- The Copy button's label fades out and in when it changes to "Copied ✓" or "Copy failed" and back. The compact bar's Copy button now does the same.
- Tapping New or pressing N fades in the new password and spins the ↻ arrow. Changing a setting doesn't animate it.
- Large type zooms in as it opens. It still closes at once.
- "More options", "Check a password" and "About" slide open and closed in browsers that support it. Others open them at once.
- The preset name field and the preset Delete button fade in.
- Changing the theme with the switch crossfades the page in browsers that support it.
- All of these new animations are off if your device asks for reduced motion.
- `docs/ios-plan.md`: a plan for a SwiftUI version for iPhone, iPad and Mac.

### Changed
- Moved `plan.md` and `CHANGELOG.md` into `docs/`.
- About's "What's new" list shows versions 1.19.0, 1.18.0 and 1.17.0.

## [1.18.0] - 2026-11-29
### Added
- The compact password bar slides in when you scroll down and slides out when you scroll back up. It doesn't animate if your device asks for reduced motion.

### Changed
- New layout: the password is on top at every screen size. Number of words, Separator and Random ALL CAPS words sit below it, in three columns on wider screens. The other options and presets are under "More options", grouped as Words, Ending, and Behavior and presets.
- The compact password bar now also appears on wide screens and landscape phones, since the password no longer stays pinned there.
- The theme setting is now a three-way Light, System and Dark switch in the top right, next to a visible "wordpass" title.
- Removed the outer card and the box around the password, so the app uses the whole page. The light theme's page background is now white.
- About's "What's new" list shows versions 1.18.0, 1.17.0 and 1.16.0.

## [1.17.0] - 2026-11-29
### Added
- A Theme setting: System (the default, which follows the device), Light or Dark. It's saved on this device and isn't part of presets. Changing it keeps the current password.

### Changed
- About's "What's new" list shows versions 1.17.0, 1.16.0 and 1.15.0.

## [1.16.0] - 2026-11-29
### Removed
- The "Easy to read" option. Skipping 0 and 1 lowered the entropy of random digits. Random digits now always use 0-9, and saved settings and presets that had it on are still kept.

### Changed
- About's "What's new" list shows versions 1.16.0, 1.15.0 and 1.14.0.

## [1.15.0] - 2026-11-29
### Added
- Estimated average cost to crack, with a fast hash (NTLM) and a slow hash (bcrypt cost 10), using November 2026 GPU speeds and rental prices. Generated passphrases are priced from their entropy.
- "Check a password" has a second, length-only bar that assumes random lowercase letters, with its own cost to crack.

### Changed
- About's "What's new" list shows versions 1.15.0, 1.14.0 and 1.13.0.

## [1.14.0] - 2026-11-29
### Added
- A Clear button in "Check a password" empties the field and masks it again.

### Changed
- Disabled buttons now look dimmed.
- About's "What's new" list shows versions 1.14.0, 1.13.0 and 1.12.0.

## [1.13.0] - 2026-11-29
### Added
- About has a "What's new" list covering versions 1.12.0, 1.11.1 and 1.11.0.

## [1.12.0] - 2026-11-29
### Changed
- The app name and subtitle are no longer shown at the top of the page; they're in About.
- Presets, including Save, Export and Import, are now below the other settings.

## [1.11.1] - 2026-11-29
### Changed
- On/off switches look more like iOS: a wider track with a pill-shaped knob that widens while pressed, in blue when on. The off track is a paler gray.

### Fixed
- On narrow screens, switches stay beside their labels, and long labels wrap.

## [1.11.0] - 2026-11-29
### Added
- Large type view for a pasted password: a button in "Check a password" shows each character large with its position number, even while the field is masked.

## [1.10.0] - 2026-11-29
### Added
- Large type view (button, or L key): shows each character large with its position number. Numbers and symbols are colored, and spaces are marked.
- Large type keeps the screen awake while open, where the browser allows it.
- On narrow screens, a compact bar with Copy and New appears once the password scrolls out of view.
- Landscape phones show the password and options side by side.

### Fixed
- The control you're using stays in place when the password changes length.
- Long passwords wrap after separators instead of in the middle of words, where they fit.
- Turning auto-copy on or off no longer replaces the password.
- Dark mode: higher-contrast buttons and Delete text, and native controls match the theme.
- Saving presets by hand now has the same 100-preset limit as importing.

### Changed
- On/off options look like switches. Touch controls are at least 44px tall, and buttons show a pressed state.
- The preset list is rebuilt only when presets change, not on every setting change.
- New default settings: 4 words, EFF Large + Filipino list, random-number separators, any word length, 1 ALL CAPS word, a number and a symbol at the end, and copy automatically on New. Easy to read stays off. Saved settings and presets are kept.

## [1.9.0] - 2026-11-29
### Security
- Added a Content Security Policy (same-origin assets only, no network connections from the page, Trusted Types) and a `no-referrer` policy.
- The app refuses to run inside a frame (clickjacking defense).
- The service worker now deletes and reads only wordpass caches. Before, it could delete other apps' caches on the same origin, or serve files from them.
- A failed copy is no longer reported as "Copied".
- `?copy=1` copies only in the installed app, so an ordinary link can't overwrite the clipboard.
- The checked password is also cleared when you leave the page.
- Imports are limited to a total of 100 saved presets.

### Fixed
- Fractional word or caps counts in stored or imported options no longer make the password disagree with its entropy score.
- The generator throws an error on an empty word list instead of returning a blank password.
- The app still starts when browser storage is blocked.
- The `?copy=1` shortcut now opens offline.
- An unexpected word-list name now falls back to the default list.

### Added
- 25 unit tests and 25 browser integration tests (`test/`), with no dependencies.

## [1.8.0] - 2026-11-29
### Added
- "Check a password" section: paste an existing password to see its character count, estimated entropy, and strength. The estimate is an upper bound based on length and character types. The input is masked by default, is never saved, and is cleared when the section is closed.

## [1.7.0] - 2026-11-19
### Added
- Word list choice: EFF Large, EFF Short #1, EFF Short #2, a Filipino/Tagalog list of food names and everyday words (spelled phonetically), or EFF Large + Filipino. Entropy uses the actual pool size.
- "Add a symbol at the end" option (one of `!@#$%&*?=+`).
- "Easy to read" option: random digits skip 0 and 1.
- "Copied" toast.
- Export and import presets as JSON.
- PWA home-screen shortcut "Copy new passphrase" (`?copy=1`).

## [1.6.0] - 2026-11-19
### Added
- Saved presets: save the current options under a name, reapply or delete them (stored on-device only).
- Tablet and desktop layouts: wider card, two-column result/options on screens 960px+, sticky result, larger type, 44px touch targets on touch devices.
- Keyboard shortcuts on desktop: N = new, C = copy.
- Optional "Open Passwords app" link that runs a user-made Shortcut named "Open Passwords" (Apple provides no public `passwords://` scheme).

### Changed
- Word-list filtering is memoized and caps-position selection is O(k) instead of O(n).

## [1.5.0] - 2026-11-17
### Changed
- When a new version is found, the app clears old caches, re-downloads all assets bypassing the HTTP cache, and reloads automatically.
- Update check also runs whenever the app returns to the foreground.

## [1.4.0] - 2026-11-17
### Changed
- Password is now always displayed in a monospace font.

## [1.3.0] - 2026-11-17
### Added
- Semicolon separator.
- Pre-commit hook (`.githooks/pre-commit`) that updates the About timestamp on every commit.

### Changed
- Removed the password font option (and the unused Source Serif 4 and JetBrains Mono fonts).
- Removed the "Capitalize words" option.
- Separator picker is now a dropdown instead of a segmented control.

## [1.2.1] - 2026-11-17

### Added
- Password character count shown next to the entropy readout.

### Fixed
- Double-tapping quickly no longer zooms the page (pinch zoom still works).

## [1.2.0] - 2026-11-17

### Added
- Installable offline web app: web manifest, icons, and a service worker (Add to Home Screen on iPhone/iPad).
- "Copy automatically on New" option.
- Bundled open-source fonts (SIL OFL 1.1): Inter (sans), Source Serif 4 (serif), JetBrains Mono (mono), with a password font picker. No external font requests.
- "Apple-style" preset: 4 words, hyphens, capitalized, ending in a number.
- Word length filter (any, or up to 8/7/6/5 letters); strength uses the filtered list size.
- "Copy & open Passwords app" button (`passwords://`, iOS 18+ / macOS 15+).
- About section showing version and release timestamp, plus credits.

### Changed
- Hyphenated words (e.g. "drop-down") are excluded when the hyphen separator is selected.

## [1.1.0] - 2026-11-17

### Added
- Hyphen, space, and comma separators (alongside periods and numbers).
- "Random ALL CAPS words" slider: choose how many words, picked at random positions, are fully uppercase. Counted in the entropy (adds log2 C(n, k) bits).
- One-tap copy: tap the password itself, or the large Copy button, for pasting into Apple Passwords or any other app.

## [1.0.0] - 2026-11-17

### Added
- Random full-word passphrase generator using the EFF Large Wordlist (7,776 words).
- Separator choice: periods or random digits.
- Adjustable word count (3-15), optional capitalization, optional trailing digit.
- Entropy-based strength meter (Weak to Excellent).
- One-click copy, light/dark theme, options remembered in `localStorage`.
- Node tests (`node test.js`) for entropy math, formatting, and RNG uniformity.
- Project plan, README, MIT license.
