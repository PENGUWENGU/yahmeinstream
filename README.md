# YahStream

One streaming hub for Android phones, tablets and Fire TV. It combines Miruro (anime), MeowTV (movies, TV, anime and live TV) and Catflix (movies and TV) in one app with the classic Cinecat / ZStream look and feature set.

- Version 2.1.0 (`versionCode` 21), package `com.yahstream.app`.
- New package name: this build installs next to ZStream, not over it. The signing key (`android/keystore/zstream.keystore`, alias `zstream`) is the same, so later YahStream builds update in place through the built-in updater.
- Branding: black and white skull icons and banners (MeowTV style), YahStream name and wordmark.

## What is new in 2.1

- Browse page (compass button in the top bar and "Browse" on Home): filters for type (Movies, TV Shows, Anime), order (Popular, Newest, Oldest, Top rated), genre, year and rating, with "Show more titles" to load the next 20. Genre chips on every title page open Browse with that genre.
- Title pages now show a cast row (tap a name for the actor's profile, biography and filmography; tap a title there to open it) and a "More like this" rail from TMDB recommendations.
- Home rail "Trending Today" (Trending renamed "Trending This Week").
- Live TV: after picking a channel the app asks MeowTV for the channel's servers, shows a stream picker (quality / VIP) when there is more than one, plays the chosen one, and falls back through the other servers when a stream fails; when MeowTV is down it shows the reason and Retry.
- MeowTV Watchlist: bookmarks are pushed with status "watching" (before they could land under "Planned" on the website) and the status is kept when sync merges.
- Checked on an Android 14 phone emulator and an Android 13 Android TV emulator (WebView 101): every page, D-pad focus, one movie (Dune), one TV show (Breaking Bad) and one anime (Frieren) played with real streams, plus player sheets, the actor sheet and the Live TV picker with mocked channel servers.

## What is in 2.0

**Look and app shell**
- Classic Cinecat skin: deep-indigo background, rounded cards, indigo sheets with a drag handle, back chevron, white pill buttons, purple switches and sliders.
- Top bar with brand, tabs (Home, Anime, Live TV, My List), Search and Settings buttons and the profile avatar. On phones it becomes a bottom navigation bar. On Fire TV the same bar shows and the focus ring is large and bright.
- Home: greeting and sync line, featured hero, then rails (Continue Watching, Bookmarks, Trending, Popular TV, Now Playing, Anime, Top Rated, Upcoming, Watch History, Popular Movies). Each rail can be turned off, reordered or switched between rails and grid in Settings > Home.
- Anime tab (Popular, Top rated, Anime movies; Miruro first), Search (All / Movies / TV Shows / Anime filters, recent searches), My List (Continue Watching, Bookmarks, History tabs), Detail page (backdrop, poster, rating, genres, overview, Play / Resume, Bookmark, season picker, episode list or compact number grid, resume line, Miruro match badge, source order note).
- Live TV tab: MeowTV channel list with search and groups. When MeowTV's live service is down the tab shows a clear error with Retry.

**Accounts that really sync**
- Profiles ("Who's watching"): first launch creates a local **Guest** profile; add, rename, pick colors and icons, delete, switch. Each profile keeps its own Catflix and MeowTV sign-ins and its own cached library.
- Catflix sign in / create account, MeowTV sign in / sign up (the Altcha proof-of-work check is solved in the app).
- Bookmarks, Continue Watching (progress) and finished watch history are pulled from Catflix and MeowTV and pushed back: adding a bookmark, watching, finishing, removing or clearing changes both the app and the websites. Per-service sync state shows in Account and Sync now forces a pull + push.
- Miruro account sign-in is blocked by Cloudflare, so Miruro cannot be linked. Miruro anime plays and is saved in the profile's local bookmarks, Continue Watching and history.

**Player (old Cinecat sheets)**
- Dock: progress line with buffer and markers, time, Play/Pause, Seek, -10s, +10s, Next, Subtitles, Audio, Quality, Sources, Episodes, Video, Fill and More. Top bar: back, title, episode line, source and language badges, info, bookmark and Watch Party buttons.
- Sources sheet: sites in priority order (Miruro for anime; MeowTV, Catflix for movies and TV), streams grouped by source, active stream ticked, single-stream rows switch directly.
- Episodes sheet: episode list with watched marks, or a compact number grid (setting).
- Subtitles sheet: Off, English tracks (duplicates merged), Custom subtitles, Sync subtitles to audio (ElevenLabs word timing or audio analysis).
- Custom subtitles sheet: Native video subtitles, Subtitle delay, Fix capitalization, Text size (50–400 % slider, press the percent for an exact size to 1000 %), Background opacity, Background blur, More style (bold, font, line spacing, vertical position, text color, text outline) and Reset.
- Video settings sheet: Hold Fullscreen fill mode (Crop / Stretch), Fill mode (Fit / Crop / Stretch), Brightness, Volume booster (boost engine above 100 %), Just this movie / Always for this title, Autoplay, Hover thumbnails, Who's this? (actor lookup), playback speed, upscaler, spatial audio, extended buffering and Reset this title.
- Quality sheet: 4K, 1080p, 720p, 480p, 360p rows with real availability and a tick on the active level, Automatic quality, and a link to switch source.
- Watch Party sheet: Private / Public, Host a Watch Party (code + Copy / Leave), Join a Watch Party, Use legacy Watch Party.
- Audio sheet, Playback speed, Upscaler and Spatial audio sheets.
- Quality of life: automatic source fallback, resume position kept across fallback sources, HLS, subtitle auto-sync, skip intro/outro, next episode overlay, D-pad Seek mode with 5 second steps.

**Customization (Settings, 8 tabs)**
- Appearance: 8 themes (Midnight Indigo, Violet Dusk, Deep Sea, Emerald, Crimson, Gold, Rose Quartz, Carbon B&W), accent color override, app font, card size and style, low performance mode.
- Home: home layout editor (show/hide and order rows), compact episodes.
- Playback: autoplay, auto-skip intro/outro, next episode prompt, preferred quality, automatic quality, hover thumbnails, actor lookup, extended buffering, compact episodes.
- Subtitles: auto English subtitles, anime SDH only, auto-sync, ElevenLabs key, text size, delay, background, blur, outline, bold, font, line spacing, vertical position, color, fill mode, brightness, volume booster, hold fullscreen mode.
- Sources & picture: Miruro / MeowTV / Catflix on or off, priority order for anime and for movies and TV, Miruro audio (sub/dub), upscaler, spatial audio.
- Library & data: counts for the active profile, export and import backups (JSON, no passwords or tokens), clear Continue Watching / history.
- Updates: installed version, update source, Check for updates, update banner and download progress.
- About: version, feature list, limits.

**Accounts and data details**
- Local storage keys stay `zstream.*`; only visible branding changed.
- Profiles live in `zstream.profiles.v2`; each profile has its own cache (`zstream.scope.v2.<profile>.…`). Watch data is loaded from Catflix and MeowTV and pushed back, so the cache is for offline use.
- Catflix: `backend.catflix.mov` (`/users/@me`, bookmarks, progress, watch-history). MeowTV: `api.meowtv.ru` (watchlist, progress). Passwords are never stored; only service tokens are kept in the profile.
- Finished playback is written to Catflix watch history; in-progress positions use the progress endpoints of both services.

## Known limits

- Miruro account linking is blocked by Cloudflare. Miruro anime catalog and streams still work without a Miruro sign-in.
- Watch Party works between YahStream windows on the same device (BroadcastChannel + localStorage ping: second window, split screen, another browser profile). Catflix public parties use a separate online relay that the app cannot reach; that row shows an offline notice.
- "Who's this? (actor lookup)" shows the top cast of the title from TMDB while paused. It is not face recognition.
- Live TV depends on MeowTV's channel service, which answered HTTP 500 during this build; the tab shows the error and Retry. The server picker and fallback were verified with mock answers. MeowTV comments also answer HTTP 500 on the site itself.
- Subtitles and audio are English only. No offline downloads, casting, Trakt or Simkl sync.
- Fire TV: use Fire OS 7 or newer (WebView Chromium 84+). The JavaScript needs Chromium 80+.

## Project layout

- `android/assets/www/js/app.js` – app shell, home, anime, search, my list, detail, playback start, modals, input and keys.
- `pages.js` – account, settings, live TV, updates UI. `updater.js` – update manifest, download and install bridge. `watchparty.js` – same-device party transport.
- `core.js` – settings, themes, store, icons. `player.js` – player core (HLS, subtitles, dock, input). `player_sheets.js` – old-style sheet builder and all sheets. `player_extras.js` – fill/brightness/boost, quality, actor card, hover thumbnails, watch party, native subtitles.
- `account.js`, `catflix_account.js`, `meowtv_account.js`, `sync.js` – profiles, service adapters and two-way sync.
- `miruro.js`, `meowtv.js`, `catflix.js`, `resolver.js`, `tmdb.js`, `subtitles.js`, `subsync.js`, `audiofx.js`, `spatial.js`, `upscaler.js`, `upscaler_shader.js` – sources and playback helpers.
- `android/assets/www/css/app.css` – the full Cinecat-style skin, themes and responsive / low-performance rules.
- `android/java/com/yahstream/app` – `MainActivity`, `LocalServer`, `Proxy`, `TsAudio`, `AppUpdater`, `UpdateReceiver` (WebView shell, loopback server and proxy API, updater bridge `YahStreamUpdater`).
- `android/res` – skull launcher icons, TV banners, strings. `android/keystore` – local signing key.
- `tools/build_apk.sh` – builds and signs `dist/YahStream.apk` and writes `dist/update.json` (default `apkUrl`: `https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/YahStream.apk`).
- `tools/dev_server.mjs` – desktop dev server with the same API as `LocalServer` (port `ZS_PORT`, default 8787) and mock Catflix / MeowTV endpoints.
- `scrape_miruro.py`, `scrape_meowtv.mjs`, `scrape_catflix.mjs` and `*_sources.json` – site study scripts and findings.

## Build

Needs JDK 17, Android build-tools 35 and the Android 35 platform jar under `$ZS_TOOLS` (default `/tmp/zs-tools`): `bt/android-15`, `pf/android-35`, `jdk/jdk-17*`. Run:

```
ZS_TOOLS=/tmp/zs-tools PYTHON=python3 bash tools/build_apk.sh
```

The script writes `dist/YahStream.apk` and `dist/update.json`. Defaults: `VERSION_CODE=21`, `VERSION_NAME=2.1.0`. The signing key is `android/keystore/zstream.keystore` (alias `zstream`); the password comes from `ZS_KS_PASS` or `android/keystore/keystore.pass` (not committed).

Dev server: `bun tools/dev_server.mjs` and open `http://127.0.0.1:8787/`. For a TV on the same network use `ZS_HOST=0.0.0.0`.

Publish: push `main`, create a GitHub Release tagged with the version (for example `v2.1.0`), upload `dist/YahStream.apk` and `dist/update.json`, and mark it latest. Installed copies read `https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/update.json`.
