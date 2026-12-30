# YahStream

![Version](https://img.shields.io/badge/version-2.1.2-6c5ce7?style=flat-square)
![Android](https://img.shields.io/badge/Android-7.0%2B-3ddc84?style=flat-square&logo=android&logoColor=white)
![Devices](https://img.shields.io/badge/Phone%20%7C%20Tablet%20%7C%20Android%20TV%20%7C%20Fire%20TV-1c1a33?style=flat-square)

**One streaming hub for Android phones, tablets, Android TV, Google TV and Amazon Fire TV.**

YahStream brings Miruro (anime), MeowTV (movies, TV, anime and live TV) and Catflix (movies and TV) together in one app. Connect your Catflix and MeowTV accounts to keep bookmarks, Continue Watching and watch history in sync between the app and the services.

[**Download the latest APK**](https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/YahStream.apk) · [**Latest release**](https://github.com/PENGUWENGU/yahmeinstream/releases/latest)

| | |
| --- | --- |
| **Version** | 2.1.2 (`versionCode` 23) |
| **Package** | `com.yahstream.app` |
| **Requirements** | Android 7.0+ (API 24); Fire OS 7+ |
| **APK size** | 1,284 KB (1,314,768 bytes) |
| **SHA-256** | `e8e85f8137dc09a7b803270fbba681d775c0edc022005ca4b559e3a1f9da8c19` |

## Screenshots

| Google TV | Google TV |
| :---: | :---: |
| ![Home on Google TV](docs/screenshots/tv-home.png) **Home** — synced library and featured title | ![Continue Watching on Google TV](docs/screenshots/tv-continue-watching.png) **Continue Watching** — D-pad focus with full focus ring |
| ![Title page on Google TV](docs/screenshots/tv-detail.png) **Title page** — resume, bookmarks and source order | ![Player settings on Google TV](docs/screenshots/tv-player-settings.png) **Player settings** — Bookmark in the More sheet |
| ![Settings on Google TV](docs/screenshots/tv-settings.png) **Settings** — Library & data | ![TalkBack focus on Google TV](docs/screenshots/tv-talkback.png) **TalkBack** — screen-reader focus on a button |

<p align="center">
  <img src="docs/screenshots/phone-home.png" width="300" alt="YahStream Home on an Android phone">
  <br>
  <em>Home on an Android phone — bottom navigation, 44 dp targets and a compact top bar.</em>
</p>

## Features

### One library, three sources

- **Miruro** anime, **MeowTV** movies / TV / anime / live TV and **Catflix** movies / TV in one search and one home screen. Source priority is configurable in Settings.
- **Home rails:** Continue Watching, Bookmarks, Trending This Week, Trending Today, Popular TV, In Cinemas, Anime Spotlight, Top Rated, Coming Soon and Watch History. Rail order and rail / grid style can be changed in Settings.
- **Browse** with type (Movies, TV Shows, Anime), order (Popular, Newest, Oldest, Top rated), genre, year and rating filters, plus "Show more titles" paging.
- **Anime** tab, **Search** with type filters and recent searches, and **My List** with Continue Watching, Bookmarks and History tabs.
- **Title pages** with backdrop, poster, rating, genres, overview, cast row (actor profile, biography and filmography), "More like this", season picker, episode list or compact number grid, resume line and source order note.
- **Live TV:** MeowTV channel list with search and groups, channel server picker when more than one stream exists, and automatic fallback through the other servers on failure.

### Real account sync

- **Profiles ("Who's watching"):** a local Guest profile on first launch; add, rename, switch, recolor and delete profiles. Each profile keeps its own Catflix and MeowTV sessions and cached library.
- **Catflix** sign in / create account and **MeowTV** sign in / sign up (the Altcha proof-of-work check is solved in the app). Passwords are never stored.
- **Two-way sync:** bookmarks, Continue Watching progress and finished watch history are pulled from and pushed to Catflix and MeowTV. Per-service state shows in Account, and **Sync now** runs a pull and push.
- **Safe write queue:** a bookmark, progress or history change that cannot be saved stays at the front of a saved queue and is retried on the next sync or app start. Sync now shows an error instead of claiming success while a save is pending.
- **Miruro** needs no account: anime plays without linking, and Miruro picks are saved in the active profile's local bookmarks, Continue Watching and history.
- **Built-in updater** with update notes, download progress and APK install from the latest GitHub release.

### Player

- HLS playback with automatic source fallback, resume position kept across sources, next-episode prompt, skip intro / outro and D-pad Seek mode.
- Dock: progress bar with buffer and markers, time, Play / Pause, Seek, -10 s, +10 s, Next, Subtitles, Audio, Quality, Sources, Episodes, Video, Fill and More.
- Top bar: close, title and episode line, source and language badges, info, Bookmark and Watch Party. **Bookmark is also in the More sheet** under "My List".
- Sheets: Sources, Episodes, Audio, Quality, Subtitles, Custom subtitles, Video settings, Playback speed, Upscaler, Spatial audio, Watch Party and More.
- Customisation: fill / crop / stretch modes, brightness, volume boost, subtitle delay, text size and style, background blur, hover thumbnails and "Who's this?" cast lookup.
- D-pad Seek mode steps through the video in 5-second jumps.

### Phones, TV and accessibility

- **Google TV / Android TV / Fire TV layout:** native TV detection adds a TV layout with a safe frame, larger titles and controls, and 48 dp buttons and top-bar icons.
- **Phone layout:** bottom navigation, 44 dp touch targets, a hidden top-bar avatar, and a compact top bar for narrow screens.
- **Focus that stays put:** every remote control has a visible focus ring; rail focus is not clipped; title pages focus Resume / Play first; Back restores the scroll position and the focused card after title pages, and returns focus to the opener after the player.
- **Real modal dialogs:** focus moves inside the dialog, Tab and Shift+Tab stay inside it, the background app is inert and hidden from accessibility trees, and focus returns to the opener on close.
- **Screen readers:** navigation landmarks and labels, `role="switch"` with `aria-checked` on switches, pressed / selected states on tabs and segmented buttons, a named player dialog, and a sheet that hides the player controls behind it. Tested with TalkBack (see below).
- **Forms:** sign-in fields keep what you typed after a validation error and move focus to the field that needs attention.
- **Look and feel:** eight colour themes, accent override, app font, card size and style, and a low performance mode that turns off blur, shadows and extra animation.

## What's new in 2.1.2

- Restored the classic Cinecat phone and TV layout and scaled the TV layout to the screen size.
- Fixed the blank screen on Android 10 WebView and invisible dialogs and player on Android 11 WebView.
- Kept Settings tabs spaced on old WebViews, enlarged carousel dot tap areas, and named the Live search field.
- MeowTV sends ticket requests one at a time and retries transient stream failures.
- Catflix loads on older WebViews and sends Android User-Agent, Origin and Referer headers to the CDN.

## What's new in 2.1.1

- TV layout with safe margins, larger text and 48 dp buttons, top-bar links and icons; phone top bar fits narrow screens with 44 dp targets.
- Launch focus on Home, title pages opening on Resume / Play, and Back restoring scroll position and focus on Home, title pages, player and dialogs.
- Bookmark is reachable from the remote inside the player's More sheet.
- Player, sheets and dialogs hide the background from screen readers, trap focus, and return focus on close. Buffering stays behind open sheets.
- Sign-in drafts survive errors; switches and tabs announce their state; the update-check dialog cancels cleanly.
- Home shows an offline error with Try again instead of an empty library.
- Failed bookmark / progress / history saves stay in a saved queue, block the next pull so local changes are not overwritten, and make Sync now report an error instead of false success.
- The clock icon in the "watched" chip on title pages no longer renders oversized.

## What's new in 2.1.0

- Browse page with type, order, genre, year and rating filters and paging.
- Cast row with actor profiles and filmography, and a "More like this" rail from TMDB recommendations.
- Live TV channel server picker and automatic fallback.
- Trending Today rail; MeowTV Watchlist bookmarks are saved as "watching".
- New YahStream skull branding with the existing `com.yahstream.app` package and signing key.

## Download and install

1. Open the [latest release](https://github.com/PENGUWENGU/yahmeinstream/releases/latest) and download `YahStream.apk` (or use the [direct APK link](https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/YahStream.apk)).
2. On the phone, tablet or TV, allow installs from the browser or file manager when Android asks.
3. Install and open YahStream, then connect Catflix or MeowTV from **Account**, or use the local Guest profile.
4. Check the SHA-256 above if you want to verify the download. Future 2.1.x builds install in place through the built-in updater when they use the same signing key.

## Tested on

- **Google TV emulator** (Android 16, 1280×720 at 213 dpi): TV layout, D-pad navigation, focus rings, title page and Back focus / scroll restore, Settings switches, modal focus trap, real 720p playback, player More sheet and Bookmark row.
- **Android 14 phone emulator** (720×1280 at 320 dpi): Home load, 360 dp top bar and bottom navigation, 44 dp targets, sign-in form error handling, real Catflix and MeowTV sign-in and sync.
- **Real service accounts:** Catflix and MeowTV test accounts connected, synced Continue Watching and history, and played a real stream from the synced Continue Watching row.
- **TalkBack:** the TalkBack package from the Android 14 image was enabled on the Google TV emulator. The service bound with spoken feedback, drew its green focus box on the "Clear watch history" button, and announced "Clear watch history, Button" through the app's accessibility nodes.
- **Write failure handling:** with account writes blocked, a bookmark change stayed in the saved queue and Sync now reported an error instead of success.

## Known limits

- No physical Fire TV device was available for this release; TV behaviour was tested on the Google TV emulator.
- Live TV depends on MeowTV's channel service. When the service is unavailable, the tab shows the error and Retry. The server picker and fallback were verified with mock responses.
- Miruro account linking is blocked by Cloudflare. Miruro catalog, streams and anime playback work without a Miruro sign-in; Miruro picks stay in the local profile library.
- Watch Party works between YahStream windows on the same device (split screen, a second window or another browser profile). The Catflix public party relay is not reachable from the app.
- "Who's this?" shows the top cast of the title from TMDB while paused. It is not face recognition.
- Subtitles and audio are English only. There are no offline downloads, casting, Trakt or Simkl sync.
- Fire TV needs Fire OS 7 or newer (WebView Chromium 84+). The JavaScript needs Chromium 80+.

## Build from source

The build script uses `aapt2`, `javac`, `d8`, `zipalign` and `apksigner` directly; Gradle is not needed.

**Requirements:** JDK 17, Android build-tools 35 and the Android 35 platform jar. Point `ZS_TOOLS` at a folder with this layout:

```
$ZS_TOOLS/bt/android-15/          aapt2, zipalign, lib/d8.jar, lib/apksigner.jar
$ZS_TOOLS/pf/android-35/android.jar
$ZS_TOOLS/jdk/.../bin/            java, javac, jar, keytool (JDK 17)
```

Then run:

```bash
export ZS_TOOLS=/path/to/tools
export ZS_JDK="$ZS_TOOLS/jdk/bin"
PYTHON=python3 bash tools/build_apk.sh
```

The script writes `dist/YahStream.apk` and `dist/update.json`. Defaults are `VERSION_CODE=23` and `VERSION_NAME=2.1.2`. The signing key is `android/keystore/zstream.keystore` (alias `zstream`); it is not committed. The password comes from `ZS_KS_PASS` or `android/keystore/keystore.pass`.

For browser development, `bun tools/dev_server.mjs` serves the UI with the same local API on `http://127.0.0.1:8787/` (set `ZS_HOST=0.0.0.0` to open it from a TV on the same network).

**Publishing:** push `main`, create a GitHub Release tagged `v2.1.2` and mark it latest, then run the **Publish release assets** workflow from the Actions tab (enter the tag) to attach `dist/YahStream.apk` and `dist/update.json` to that release. Installed copies read `https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/update.json`.

## Project layout

- `android/assets/www/` — UI, CSS, icons and the vanilla JavaScript modules:
  - `js/app.js` — shell, Home, Anime, Search, Browse, My List, title pages, playback start, dialogs and keys.
  - `js/pages.js` — Account, Settings, Live TV and Updates UI. `js/updater.js` — update manifest, download and install bridge. `js/watchparty.js` — same-device party transport.
  - `js/core.js` — settings, themes, store, icons. `js/player.js` — player core (HLS, subtitles, dock, input). `js/player_sheets.js` — sheet builder and all sheet pages. `js/player_extras.js` — fill / brightness / boost, quality, actor card, hover thumbnails, Watch Party and native subtitles.
  - `js/account.js`, `js/catflix_account.js`, `js/meowtv_account.js`, `js/sync.js` — profiles, service adapters and the persisted write queue.
  - `js/miruro.js`, `js/meowtv.js`, `js/catflix.js`, `js/resolver.js`, `js/tmdb.js`, `js/subtitles.js`, `js/subsync.js`, `js/audiofx.js`, `js/spatial.js`, `js/upscaler.js`, `js/upscaler_shader.js` — sources and playback helpers.
  - `css/app.css` — Cinecat-style skin, themes, responsive rules, TV layout and accessibility / low-performance styles.
- `android/java/com/yahstream/app/` — WebView shell, loopback server and proxy API, updater bridge, update receiver and TV detection.
- `android/res/` — skull launcher icons, TV banner and strings.
- `tools/` — `build_apk.sh` (build and sign the APK and write `update.json`), `dev_server.mjs` (desktop dev server) and APK packaging helpers.
- `docs/screenshots/` — screenshots from the Google TV and phone test runs.
- `dist/` — signed `YahStream.apk` and the current `update.json`.
- `scrape_miruro.py`, `scrape_meowtv.mjs`, `scrape_catflix.mjs` and `*_sources.json` — site study scripts and findings.

YahStream is an independent client and is not affiliated with Miruro, MeowTV, Catflix or TMDB.
