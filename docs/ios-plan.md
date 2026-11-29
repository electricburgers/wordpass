# Plan: wordpass for iPhone, iPad and Mac (SwiftUI)

Status: **planned, not started.** Written 2026-11-29 against web v1.18.0.

A native Swift and SwiftUI version of wordpass, installed on iPhone and iPad with [Sideloadly](https://sideloadly.io). The web app stays and remains the reference for behavior.

## Goals

1. Feature parity with web v1.18.0.
2. One SwiftUI codebase for iPhone, iPad and Mac.
3. Same randomness and strength math as `gen.js`, proven by tests.
4. Installable with a paid Apple Developer account.
5. Private: no network code, no analytics, no third-party packages, and passwords are never saved.

## Non-goals

- App Store or TestFlight release.
- Saving passwords, accounts or sync (including iCloud).
- Password AutoFill extension, widgets or other app extensions. None is needed for parity with the web app.
- Replacing the web app.

## Platforms

| Platform | Build | Install | Expiry with a paid account |
| --- | --- | --- | --- |
| iPad, iPhone | iOS app (universal) | Unsigned IPA, signed and installed by Sideloadly | Up to 1 year, then refresh |
| Mac (recommended) | Native macOS app from the same target | Built and run on your Mac, signed to run locally | No expiry expected (check in milestone 1) |
| Mac (alternative) | The iOS IPA | Sideloadly, choosing the Mac as the device (Apple Silicon only) | Up to 1 year, then refresh |

The native build is recommended for Mac because it gets real windows, menus and keyboard shortcuts, can use the App Sandbox to block networking, and doesn't depend on Sideloadly. The IPA route needs no extra code, so it stays available. In that mode the app runs as an iPad app, so Mac-only code (`#if os(macOS)`) doesn't run.

**Minimum versions:** iOS, iPadOS and macOS 26.0. All include the SwiftUI scroll APIs used by the compact bar, and no availability checks for older versions are needed. Check that every iPhone, iPad and Mac you'll use can run version 26.

**Toolchain on this Mac:** Xcode 27.2, Swift 6.4, XcodeGen (Homebrew), Sideloadly 0.70.

## Project layout

```
ios/
  project.yml              # XcodeGen spec; the .xcodeproj is generated and not committed
  WordpassKit/             # Swift package: pure logic, no UI
    Package.swift
    Sources/WordpassKit/   # Generator, Entropy, CrackCost, Options, PresetFile
    Sources/WordpassKit/Resources/  # large.txt, short1.txt, short2.txt, fil.txt
    Tests/WordpassKitTests/
  App/
    WordpassApp.swift
    Model/                 # AppModel (@Observable), Storage (UserDefaults)
    Views/                 # Main, Options, Presets, LargeType, Check, About
    Platform/              # Clipboard, ScreenAwake, OpenPasswords
    Assets.xcassets
  UITests/
  scripts/
    export-words.js        # words*.js -> Resources/*.txt
    export-vectors.js      # gen.js -> test vectors (JSON)
    build-ipa.sh
```

It lives in this repo so the word lists, math and changelog stay together. Build output (`ios/build/`, `*.ipa`, `*.xcodeproj`) goes in `.gitignore`.

## Core logic (`WordpassKit`)

Port `gen.js` function for function.

| `gen.js` | Swift notes |
| --- | --- |
| `randInt` | Keep the same 32-bit rejection sampling, over an injectable `RandomNumberGenerator`. The app uses `SystemRandomNumberGenerator`; tests use a scripted one. Throw on a range outside 1...2^32. |
| `pickDistinct`, `log2Choose` | Direct port. Keep the order of random draws so test vectors match. |
| `filterWords` | Same length cap and hyphen rule. Cache results. |
| `generate` | Same options. Throw on an empty word list. |
| `buildList` | Same de-duplication for `large+fil`, keeping order. |
| `entropyBits`, `strengthLabel` | Same formula and thresholds (40, 60, 80, 100). |
| `estimateBits` | Count `unicodeScalars`, not `Character`, to match the web's code point count. Same character classes. |
| `crackCost`, `formatCost`, `lengthBits` | Same constants (340e9 and 9,500 guesses/second, $0.60/GPU hour, dated November 2026). Format with the `en_US` locale. |

**Word lists:** `words*.js` stays the source of truth. `export-words.js` writes one word per line. A test fails if the exported files differ from the JavaScript lists (sizes 7,776, 1,296 and 1,296, plus the Filipino list).

**Options:** same keys, defaults and limits as `app.js`: `count` (3-15, default 4), `separator` (default `numbers`), `trailingDigit` (true), `capsCount` (1, at most `count`), `maxLen` (0, 5-8), `autoCopy` (true), `list` (`large+fil`), `trailingSymbol` (true). Stored and imported data is untrusted: decode each field separately and fall back or clamp, as `sanitize` does, so one bad field doesn't discard the rest.

## UI parity

| Web feature | SwiftUI approach |
| --- | --- |
| Password display | Monospaced system font, centered, tap to copy. Add zero-width spaces after separators for wrapping, **in the displayed text only**. Copy always uses the original string. |
| Copy, New, Large type | Buttons. "Copied" toast as an overlay, with a VoiceOver announcement. |
| Strength bar and cost | Custom bar, width `bits / 120`, with the label and cost text below. |
| Number of words, ALL CAPS | `Slider` with step 1 and a value label. |
| Separator, word list, word length | `Picker` with the menu style. |
| Switches | `Toggle`. |
| Three columns when wide | Choose by available width (about 720 pt), not by device, so Split View, Stage Manager and Mac window resizing work. |
| More options | `DisclosureGroup`: Words, Ending, Behavior and presets. |
| Control stays put while sliding | Give the password area a stable minimum height during a drag. Test with 3 to 15 words. |
| Compact password bar | Overlay shown once the password scrolls off screen. No animation with Reduce Motion. |
| Theme (Light, System, Dark) | Segmented control at the top right, applied with `preferredColorScheme`. Check that switching back to System updates at once on both platforms. Not part of presets. |
| Large type | Full-screen cover on iPhone and iPad, sheet on Mac. `LazyVGrid` of numbered characters, colored digits and symbols, `␣` for spaces. Cleared on close and when the app goes to the background. |
| Keep screen awake in Large type | iOS: `isIdleTimerDisabled`. Mac: a `ProcessInfo` activity that prevents display sleep. Release both on close. |
| Check a password | `SecureField` and `TextField` behind "Show password", autocorrect and autocapitalization off. Both bars, cost, Large type and Clear. Cleared when the section closes or the app goes to the background. |
| Presets | Save, apply, delete. Limit 100, names up to 30 characters. |
| Export and import | `fileExporter` and `fileImporter` with the **same JSON format** as the web app (`{"wordpass": 1, "presets": {...}}`). Reject files over 1 MB. This is how presets move between the web app and this one. |
| `N`, `C`, `L` shortcuts | Hardware keyboard on iPad and Mac, ignored while typing in a field. While Large type is open, only `L` (close) works. On Mac, also add menu commands. |
| `?copy=1` shortcut | A "Copy new passphrase" Home Screen quick action, and an App Intent for Shortcuts that opens the app. Verify both after sideloading. |
| Open Passwords link | iOS: the same "Open Passwords" Shortcut URL, off by default. Native Mac: try opening Passwords.app directly by bundle ID. |
| About | Version, build date, What's new, EFF (CC BY 3.0 US) credit, cost assumptions, source link. |
| Offline | Nothing to do: everything is bundled. No service worker. |

Accessibility: Dynamic Type, VoiceOver labels (including "space" in Large type), 44 pt touch targets, Reduce Motion, and strength never shown by color alone.

The app uses the system font, so Inter isn't bundled. The app icon is made from `icons/icon.svg` as a 1024 px PNG.

## Security and privacy

- **No networking:** no networking APIs or web views. A test scans the app sources for them. External links open in the browser.
- **Mac:** turn on the App Sandbox with only user-selected file access, and no network entitlement. iOS has no equivalent setting.
- **Storage:** `UserDefaults` holds only options, presets, theme and the Open Passwords setting. Never a password. Add a privacy manifest declaring `UserDefaults` use.
- **No logging** of passwords.
- **App switcher:** cover the screen when the app isn't active, so the snapshot doesn't show a password.
- **State restoration:** don't restore any password field or the generated password.
- **Clipboard:** by default, copying behaves like the web app, so Universal Clipboard keeps working. Mark Mac copies as concealed so clipboard managers that honor the marker skip them. See the open question about expiry.
- **Keyboards:** `SecureField` blocks third-party keyboards, but the "Show password" text field may not. Test this, and note it in the app if needed.

## Build the IPA

`ios/scripts/build-ipa.sh`:

1. Run `export-words.js`, then `xcodegen generate`.
2. `xcodebuild archive` for `generic/platform=iOS`, Release, with `CODE_SIGNING_ALLOWED=NO`.
3. Copy the `.app` from the archive into `Payload/` and zip it as `ios/build/wordpass-<version>.ipa`.

Sideloadly signs it during install. The app needs no special entitlements.

## Install with Sideloadly

First time on an iPad or iPhone:

1. Connect by USB and tap **Trust** on the device.
2. Drag the IPA into Sideloadly, choose the device, enter your Apple ID and start.
3. Turn on **Developer Mode**: Settings > Privacy & Security > Developer Mode.
4. Trust your profile: Settings > General > VPN & Device Management (the name varies by version), then tap your Apple ID.

With a paid Apple Developer account, the [Sideloadly FAQ](https://sideloadly.io/faq) says apps last up to 1 year, and the 3-app limit for free accounts doesn't apply.

**Auto-refresh:** turn it on when you sideload. The Sideloadly daemon re-signs apps near expiry when it sees the device over USB or Wi-Fi. For Wi-Fi, connect by USB once, turn on "Show this iDevice when on Wi-Fi" in Finder, keep both on the same network, and keep the device screen on.

**Updating:** install the new IPA with the **same Apple ID and bundle ID**, so it replaces the old app and should keep its data. A different Apple ID or bundle ID can create a second app with empty settings. Export presets before changing either, or before deleting the app.

**Your Apple ID:** Sideloadly asks for your Apple ID and password, and its FAQ says they go only to Apple. It also says app-specific passwords work only partially: with a paid account and the Remote Anisette option turned off. Try one first, so Sideloadly doesn't need your main password. With the Remote Anisette option, the FAQ says your IP address, OS and Sideloadly version go to Sideloadly's server.

**Mac through Sideloadly (alternative):** on Apple Silicon, choose the Mac in Sideloadly's device list. The FAQ lists testing only on older macOS versions (up to Ventura), so check it on yours.

## Testing

- **Unit (`swift test` in `WordpassKit`):** port the cases in `test/unit.test.js` and `test.js`: rejection sampling, uniformity, separators, caps, entropy, labels, filtering, list integrity, estimates and cost formatting.
- **Parity:** `export-vectors.js` runs `gen.js` with scripted random values and saves the inputs and outputs. Swift must produce identical passwords and costs, and matching entropy within 1e-9.
- **Storage and import:** corrupt or hostile data, oversized files, the 100-preset limit, and a real export from the web app.
- **UI (XCUITest):** first-run defaults, New, Copy, Large type, preset save and reload, Check a password clearing, and theme.
- **By hand on devices:** iPad in both orientations, Split View and Stage Manager; iPhone portrait and landscape; Mac window resizing; hardware keyboard; VoiceOver; the largest text size; app switcher cover; a Sideloadly install, update and refresh; and airplane mode.

## Milestones

1. **Install spike:** minimal app and `build-ipa.sh`. Sideload it on the iPad, run it natively on the Mac, and try the Sideloadly-on-Mac route. Also confirm that an update keeps its data. This finds signing problems before the real work.
2. **Core:** `WordpassKit`, word export, unit and parity tests.
3. **Main screen:** password, copy, New, strength, cost and all options, saved between launches.
4. **Rest of parity:** presets with import and export, theme, Large type, Check a password, About.
5. **Platform polish:** wide layout, compact bar, keyboard and Mac menus, quick action and App Intent, icon, accessibility, privacy cover.
6. **Release 1.0.0:** device checklist, README install steps, changelog entry.

The native app has its own version numbers, starting at 1.0.0. About also shows which web version it matches.

## Risks

| Risk | Response |
| --- | --- |
| The app stops opening when its signing expires (up to 1 year) | Use auto-refresh, or reinstall before then. The web app works as a fallback. |
| A new iPadOS, macOS or Apple signing change breaks Sideloadly | Milestone 1 tests the real setup. The native Mac build doesn't depend on it. |
| A changed bundle ID creates a second app with empty settings | Don't change the bundle ID. Export presets first if you must. |
| Swift and web behavior drift apart | Shared word lists and parity tests. Rerun both exports whenever the web logic changes. |
| Outdated cracking prices | Keep the date next to the figures, and update both apps together. |

## Open questions

The defaults below apply unless you decide otherwise.

1. **Mac:** native build or Sideloadly? Default: native, with Sideloadly checked in milestone 1.
2. **Clipboard expiry:** should iPhone and iPad copies expire (for example after 90 seconds)? It's safer, but you could lose a password before pasting it, and it doesn't cover the Mac. Default: off.
3. **Bundle ID:** default `io.github.electricburgers.wordpass`. Sideloadly may change it when signing, so keep its settings the same between installs.
