# ZStream

One streaming app for Android and Fire TV. It combines Miruro (anime), MeowTV (movies and TV) and Catflix in a single remote-first UI.

- Anime titles prefer Miruro sources first, with MeowTV and Catflix as backup.
- Movies and TV shows check MeowTV and Catflix.
- New in 1.5.3: in-app updates. Open Settings > Library & data > Updates and press Check for updates. ZStream reads the saved update link, downloads the new APK, checks its size, SHA-256 checksum, version and signing key, then opens the system installer. After this one-time 1.5.3 adb install, later builds update from the app. The build writes `dist/ZStream.apk` and `dist/update.json`; host both files together, then enter the `update.json` link (or its folder link) once in Update source. When an update source is saved, the app also checks quietly at launch. The first update asks the device to allow installs from ZStream.
- New in 1.5.2: English only. Audio always plays the English track when the video has one. Subtitles keep English files only, and MeowTV streams in other languages are left out. The Preferred audio language setting and the extra language tracks in the Audio menu are removed.
- New in 1.5.1: audio language is fixed. Some MeowTV and Catflix streams are one video file with many audio tracks (MeowTV's English server, for example, carries Hindi, English, Tamil, Telugu, Malayalam and Kannada). The player used to play the first track (Hindi). Now the local video proxy keeps only the English audio track, and the Audio menu shows the English track in the video. The Sources sheet now splits each site into its sources: site first (Miruro, MeowTV, Catflix), then the source host (Icarus, Cloudflare, Vault 6 Direct, Vidstream, HD, VidPlay, Aphrodite...), with every stream as its own row. New Seek control: the dock has a Seek button and the progress bar takes remote focus. Up from the dock, or Seek, pauses the video and lets Left/Right scroll slowly through it in 5-second steps (hold to keep scrolling). OK plays or pauses at that point, Down returns to the dock. Leaving the bar resumes playback.
- New in 1.5: Settings are grouped like the sites, in five tabs: Appearance, Playback, Audio & subtitles, Sources, and Library & data. Options that did the same thing are combined: one theme picker, one poster size, one subtitle size, one background box, one subtitle style (size, box, color, outline, sync), one playback speed, one picture and sound group, and one place for source sites and order. The Sources sheet in the player now shows every checked site in its own group - Miruro, MeowTV, Catflix - with a stream count, each working stream as its own row, and a short note when a site has no working stream. Catflix stays visible even when it is down. Watch history is new: every movie and episode you play is saved on this device. The Watch history page (in My List, Account and Settings > Library & data) filters by All, Anime, TV and Movies, sorts newest or oldest, searches, plays, removes single entries, or clears all. Finished episodes move Continue Watching to the next episode, and finished movies leave Continue Watching. Watched episodes show a tick on the detail page and in the player Episodes sheet. New settings: card style, preferred quality, playback speed, subtitle color, outline and sync, site on/off switches, and source order for anime and for movies and TV.
- New in 1.4: a cleaner player. The dock shows only the controls you use while watching. Speed, player options, upscaler and spatial audio sit in one Settings menu. The top bar shows one source badge and one audio/quality badge. Sheets are narrower, small screens get a bottom sheet, and the audio sheet has Mute. Hero, detail and search labels no longer show source names or raw errors, and Settings audio rows use plain names.
- New in 1.3: the app keeps the same local address on every start, so your sign-in, My List, Continue Watching and settings stay after the app restarts. On a TV remote, Enter in a sign-in field moves to the next empty field.
- New in 1.2: a new look for the whole app. The menus, home page, title page, My List, Account, Settings and player take the best parts of Catflix (pure black glass, big rounded shapes, clean bold text, pill buttons), MeowTV (large hero, numbered rails) and Miruro (floating top pill bar, hero pager, glass chips).
- Built-in player with a slim floating glass dock: progress line with buffer and intro/outro marks, Play/Pause, Seek, -10s, +10s, Next (series), Subtitles, Audio, Quality, Sources, Episodes (series) and Settings. Settings holds Playback speed, Preferred quality, Player options, Upscaler and Spatial audio. Sheets open from the right at 420 px wide, or from the bottom on screens 820 px wide or less.
- Player features: HLS (hls.js), subtitles (VTT, SRT, ASS; English only; provider tag on each track), English audio auto-pick (multi-audio MPEG-TS files are filtered by the local proxy), slow scrub bar, Mute, quality picker, speed 0.5×–2×, skip intro/outro, auto next episode, GPU upscaler modes, spatial audio modes, automatic source fallback.
- Catflix account: sign in or create an account inside the app (Account tab). The app talks to Catflix's account server, `backend.catflix.mov`. Video sources stay the same (Miruro, MeowTV, Catflix).
- Account tab when signed in: profile card (avatar, name, @username, device, session end date), Continue Watching, bookmarks grouped as Anime, TV Shows and Movies, and a "Your settings" panel whose tiles open the matching Settings picker.
- My List groups bookmarks by kind and shows Continue Watching at the top.
- Settings tabs: Appearance (theme, accent color, poster size, card style), Playback (speed, auto-skip, autoplay next, next episode timing, preferred quality, upscaler, spatial audio), Audio & subtitles (anime audio, subtitle language, size, background, color, outline, sync), Sources (Miruro, MeowTV and Catflix switches, anime source order, movies and TV source order), and Library & data (watch history, clear Continue Watching, clear watch history, clear My List, account, updates, reset, about). Each option shows an example before you pick it.
- Watch history: one record per movie or episode you play, newest first. Continue Watching keeps only what is still in progress; when an episode ends, the next episode is marked Next up.
- Remote-first UI: D-pad navigation, leanback launcher entry, TV banner, full-screen immersive mode.

## Install

APK: `dist/ZStream.apk` (ZStream 1.5.3, package `com.zstream.app`, min Android 7.0 / API 24, target API 35).

Public download: [GitHub Releases](https://github.com/PENGUWENGU/yahmeinstream/releases/latest). Download `ZStream.apk` from the latest release and install it. The same APK is also at `dist/ZStream.apk` in this repo.

Fire TV:

1. Copy `ZStream.apk` to the device (for example with the Downloader app) or run `adb connect <fire-tv-ip>:5555` then `adb install -r dist/ZStream.apk`.
2. Allow "Apps from Unknown Sources" for the installer app.
3. ZStream appears in the Fire TV app row / "Your Apps" with its banner.

Android phone or tablet: copy the APK and install it, or run `adb install -r dist/ZStream.apk`.

After 1.5.3 is installed once, later updates do not need adb. Open Settings > Library & data > Updates in ZStream, press Update source, and enter `https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/update.json`. Press Check for updates to install. On the first update, allow ZStream to install apps in the device settings screen that opens. For a local test, run `bun tools/dev_server.mjs` and use `http://10.0.2.2:8787/update.json` (emulator) or `http://<computer-ip>:8787/update.json` (TV, with `ZS_HOST=0.0.0.0`).

## App shell

- A floating glass pill bar sits at the top: logo, six tabs (Home, Anime, Search, My List, Account, Settings), and a profile chip (or a Sign in button). The active tab is a white pill. On small screens (820 px wide or less) the bar becomes a floating bottom dock.
- Home and Anime: a hero carousel with up to five featured titles, glass info chips, Play / More Info / My List buttons, arrow buttons and dots. It moves to the next title every 9 seconds when focus is not on the hero.
- Below the hero: Continue Watching (when something is in progress) and numbered rails (01, 02, ...). Cards show a type badge, a star rating and, for unfinished titles, a progress bar inside the artwork.
- My List: a Watch history button, then Continue Watching, then bookmarks grouped under Anime, TV Shows and Movies. An empty list shows a short guide with a Browse Home button.
- Watch history page: filter chips with counts (All, Anime, TV, Movies), search, newest/oldest sort, rows with poster, title, episode, progress state and time, a Remove button on each row, and Back.
- Search: Miruro anime results get a poster, rating and year from TMDB when the hit has a TMDB id; otherwise they show a letter tile.

## Remote controls

Player:

- When an episode starts, the dock shows for about 4.5 seconds (peek): you see the progress line and only the main controls (Play/Pause, -10s, +10s and Next for series). Focus stays off them so playback starts right away.
- OK toggles play/pause while no button is focused. Pausing shows the dock with Play focused.
- Left/Right seek 10 seconds while the dock is hidden. A small symbol in the middle shows what happened.
- Up shows the dock: Play/Pause, Seek, -10s, +10s, Next (series), Subtitles, Audio, Quality, Sources, Episodes (series), Settings. Down hides it again.
- Slow scroll through the video: pick Seek in the dock, or press Up to the progress bar. The video pauses, the bar grows a focus ring, and a tip shows the controls. Left/Right move 5 seconds per press; hold the key to keep scrolling slowly (about 5 seconds every 0.15 seconds after a short delay). The video frame and the time change as you move. OK plays or pauses at that point. Down returns to the dock; if the video was playing before you scrubbed, it resumes from the new point.
- The progress line above the dock shows the current time, the duration, the buffered part, and intro/outro marks when the source has them. With a mouse or touch screen, click or tap it to jump.
- When the video plays, the dock hides after 5 seconds. Left/Right/Up/Down and OK work again as soon as it is hidden. When paused, it stays.
- The top bar shows the title, the episode, and at most two short badges: source and audio/quality. Provider names and stream details stay in the Sources sheet. A small dot marks Subtitles when a track is on, and Settings when auto-skip, upscaler or spatial audio is on.
- Subtitles sheet: live sample, tracks (provider tag and language), text size, background box and Subtitle style (text color, outline, sync). Audio sheet: Mute toggle, "Audio in this video" with the English audio track and a tick when it is active, then other streams by site. Quality sheet: Auto (capped by Preferred quality), the stream's levels and Preferred quality. Sources sheet: every checked site stays as a sticky group header with a badge and count or "No stream"; inside a site, streams are grouped by their source host (Icarus, Cloudflare, Vault 6 Direct, Vidstream, HD, VidPlay, Aphrodite...) with a count, and every stream is its own selectable row (for example Sub / Dub and provider name). A site with no working stream keeps its group and a short note. Episodes sheet marks watched episodes. Settings has Playback speed, Preferred quality, Player options, Upscaler and Spatial audio. A sub-page returns to its parent on Back or Close.
- Subtitles, audio, quality and source choices close the sheet and bring the dock back with focus on that button. Option toggles, subtitle text size, background, color, outline and sync stay open with focus on the row you pressed. Speed, Preferred quality, Upscaler and Spatial audio choices return to the dock with focus on Settings.
- Back closes a Settings sub-page → Settings → dock → player → screen, in that order. For a sheet opened from the dock, Back closes it → dock. In app Settings, Back closes an open picker first. On the Watch history page, Back returns to where you opened it. On the home screen Back leaves the app.
- Media keys: play/pause, rewind (30 s), fast-forward (30 s), next episode.
- Skip Intro / Skip Outro gets remote focus automatically when it appears.
- When a stream fails, the player tries the next source by itself. If all fail it shows Retry and Choose source.

App:

- Arrows move focus. OK selects. Exception: while a text box has focus, the TV keyboard takes the arrow keys. In a sign-in or create-account field, Enter (or the keyboard's → key) moves to the next empty field, and the form submits once every field is filled; Back closes the keyboard. In Search, Enter runs the search and focus moves to the first result; Back leaves the Search tab.
- In Settings, the five tabs sit in one row (they scroll sideways on small screens). Left/Right moves across tabs, Up/Down moves through the rows. Each row has an icon and opens a picker with examples or a short note: theme swatches with mini previews, accent colors with live sample buttons, poster sizes and card styles, subtitle size, background, color, outline and sync with a live sample, and video/audio/source options with a line for each choice.
- Watch history page: Left/Right moves across filter chips, Up/Down through rows; each row has a Play button and a Remove button. Pressing the title plays the movie or episode and resumes where you stopped.
- Account tab, signed out: type with the on-screen keyboard. The app remembers the device name for next time. Your password is not stored.
- Account tab, signed in: profile card with Check sign-in and Log out, Continue Watching (first card gets focus), bookmarks grouped by kind, and the "Your settings" tiles. Press a tile to open that setting in Settings.
- Settings > Library & data > Updates: Check for updates reads the saved Update source and shows an install dialog when a newer version exists. Update source opens a text box for the link to `update.json`, the folder that holds it, or a direct `ZStream.apk` link. During install, a progress dialog shows the download percent, then the Android installer asks you to confirm. Back or Cancel stops a download before it reaches the installer.

## Project layout

- `android/assets/www` – UI and logic (HTML, CSS, JS modules), `js/account.js` (Catflix account login, register, session), `vendor/hls.min.js`, Catflix engine files, MeowTV decoder wasm.
- `android/java/com/zstream/app` – `MainActivity` (WebView shell, Back handling, immersive mode, updater bridge), `LocalServer` (loopback HTTP server for assets and the proxy API), `Proxy` (remote fetch and HLS proxy with header injection, m3u8 rewrite, MPEG-TS audio track filter, Range pass-through), `TsAudio` (MPEG-TS audio track picker for the proxy), `AppUpdater` (update download, checksum, APK checks, package installer), `UpdateReceiver` (installer status events).
- `android/res` – launcher icons, TV banner, theme.
- `android/keystore/zstream.keystore` – local signing key, alias `zstream` (not in this repo). Keep the key and its password safe; updates must use the same key. The build reads the password from `ZS_KS_PASS` or the local file `android/keystore/keystore.pass`.
- `tools/dev_server.mjs` – desktop dev server with the same API as `LocalServer`: run `bun tools/dev_server.mjs` and open http://127.0.0.1:8787/ (uses port `ZS_PORT`, default 8787; also serves `dist/update.json` and `dist/ZStream.apk` for in-app update tests). `tools/ts_audio.mjs` is the JavaScript twin of `TsAudio.java`.
- `tools/build_apk.sh` – builds and signs the APK without Gradle, and writes `dist/update.json` with the version, size and SHA-256 checksum for in-app updates. `tools/make_update_manifest.py` creates the manifest. `dist/ZStream.apk` and `dist/update.json` belong together on the update host. The default `apkUrl` points at the latest GitHub Release asset.
- `screenshots/` – app screenshots (open `screenshots/index.html` for the gallery with captions).
- `scrape_miruro.py`, `scrape_meowtv.mjs`, `scrape_catflix.mjs` – source scrapers used to study the three sites.

## Build

Needs JDK 17, Android build-tools 15 (aapt2, zipalign, d8, apksigner) and the Android 35 platform jar. `tools/build_apk.sh` looks for them under `$ZS_TOOLS` (default `/tmp/zs-tools`):

```
$ZS_TOOLS/bt/android-15/{aapt2.exe|aapt2, zipalign, lib/d8.jar, lib/apksigner.jar}
$ZS_TOOLS/pf/android-35/android.jar
$ZS_TOOLS/jdk/jdk-17*/bin/{java, javac, jar, keytool}
```

Run `bash tools/build_apk.sh` (it also needs Python 3 for `tools/package_apk.py`, which packs `classes.dex` and `assets/` into the APK). The signed APK is written to `dist/ZStream.apk` and the update manifest to `dist/update.json`. Keep the same signing key in `android/keystore/zstream.keystore` so installed copies can update. The key and password are not committed: set `ZS_KS_PASS` or put the password in `android/keystore/keystore.pass` before building.

To try updates locally, run `bun tools/dev_server.mjs`; it serves `dist/update.json` and `dist/ZStream.apk` at `/update.json` and `/ZStream.apk` (for an emulator, use `http://10.0.2.2:8787/update.json` as the Update source). For a TV on the same network, start it with `ZS_HOST=0.0.0.0` and use `http://<computer-ip>:8787/update.json`. The optional build variables are `VERSION_CODE`, `VERSION_NAME`, `UPDATE_NOTES`, and `ZS_APK_URL` (default `https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/ZStream.apk`). To publish, create a GitHub Release tagged with the version (for example `v1.5.3`) and upload `dist/ZStream.apk` and `dist/update.json` as assets. Mark it as the latest release. Installed copies then update from `https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/update.json`.

## Notes and limits

- Not included in 1.5.3: live TV channels, watch party, forum or comments, offline downloads, AniList/MyAnimeList sync, 3D, Debrid links and extensions. These need extra servers, accounts or site access that ZStream does not have. The 1.5 features work on the device with the current Miruro, MeowTV and Catflix sources.
- Watch history is saved on this device (`zstream.history.v1`). The first time 1.5 starts, unfinished Continue Watching entries with more than 10 seconds played are copied into Watch history once.

- In-app updates: the Update source must be HTTP or HTTPS. `update.json` fields are `versionCode`, `versionName`, `apkUrl` (relative to the manifest or a full URL), `sha256`, `size`, and optional `notes`. The APK must have a higher versionCode and the same signing key as the installed app. Android and Fire TV show their own install confirmation, and the first update asks for permission to install apps.
- Subtitles are English only. Audio: the player picks English when the video has several language tracks, and the Audio menu offers only the English track. A stream that has no English track falls back to its first track and shows that language in the top bar. MeowTV streams labelled in other languages are left out.
- Fire TV: use Fire OS 7 or newer (Android 9+, WebView Chromium 84 or newer). The app's JavaScript needs Chromium 80+ (`??` and optional chaining), so Fire OS 5/6 devices with older WebViews are not supported even though minSdk is 24.
- Catflix and Miruro media hosts are sometimes blocked by local networks or ISPs. The player then falls back to the next source automatically.
- Catflix sources come from the Catflix web engine bundled in `android/assets/www/catflix`.
- The Account tab sends the username, password and device name to `backend.catflix.mov` over HTTPS. The password is not stored on the device; only the session token is kept (`localStorage` key `zstream.account.v1`).
- The Catflix account server has no endpoints for bookmarks, progress, history or settings. So Continue Watching, watch history, My List and settings are saved on this device, and the Account tab shows the local data next to your Catflix profile. The app serves its pages from a fixed local port (24123) so this saved data stays after the app restarts. If that port is busy it tries 24124 to 24130 and then a random port; on such a fallback port the app starts with empty local data for that session.
- If `catflix.mov` is blocked on your network, the account server may still work because it uses a different host name.
