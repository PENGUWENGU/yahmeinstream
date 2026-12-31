# YahStream Accounts server

Small account API for the YahStream app. It runs on Freebuff Sites (Cloudflare Worker + D1).
The app talks to it only through `android/assets/www/js/ys_account.js`.

## Live site

| | |
| --- | --- |
| API base URL | `https://yahstream-accounts-qn9y7t.freebuff.site` |
| Site id | `d8e73bf6-7efc-4ab9-ae9a-04553c43bd25` |
| Preview URL | `https://yahstream-accounts-qn9y7t-preview.freebuff.site` |
| Production env | `08eed0e5-1024-402f-a9b4-5b907358b18d` (published) |
| Preview env | `38abeaf4-aa06-4952-9fcd-94a834ed6ed0` |
| D1 binding | `DB` (preview and production have their own database) |

To deploy again, use the `sites` tool with `siteId` above and manifest `freebuff-site.json`
in the repo root (`environment`: `preview` first, then `production`).

## API

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| GET | `/` or `/api/health` | | `{ ok, name }` |
| POST | `/api/signup` | `{ email, username, password }` | 201 `{ token, user }`; 409 if email or username is used |
| POST | `/api/login` | `{ login, password }` | `login` = email or username; 8 wrong tries per 15 min → 429 |
| POST | `/api/logout` | | Deletes the session (Bearer token) |
| GET | `/api/me` | | `{ user }` |
| GET | `/api/data` | | `{ data, updatedAt }` (data is null before the first save) |
| PUT | `/api/data` | `{ data, baseUpdatedAt }` | 200 `{ ok, updatedAt }`; 409 `{ error: "conflict", data, updatedAt }` when another device saved first |

Auth is `Authorization: Bearer <token>`. Tokens are random, stored in D1 only as SHA-256 hashes.
Passwords use PBKDF2-SHA256 (100k rounds). The whole sync document is capped at 2 MB.

## Data document (v1)

```json
{
  "v": 1,
  "settings": { "...": "all app settings, elevenLabsKey is removed" },
  "settingsAt": 0,
  "library": { "myList": [], "progress": {}, "history": {} }
}
```

The server only stores the latest document. The app merges: bookmarks, progress and history are
combined (newer record wins on the same key), and themes/settings come from the side with the
newer `settingsAt`.

## Tests

```bash
cd account-server
npm install                                  # wrangler for local runs
node test.mjs                                # API checks (default: local http://127.0.0.1:8787)
node test.mjs https://yahstream-accounts-qn9y7t.freebuff.site
node test-client.mjs                         # app sync client against the live server
node test-ui.mjs                             # Account page panel and button handlers (Node, no browser)
```

Local server: `./node_modules/.bin/wrangler dev --port 8787 -c wrangler.jsonc --ip 127.0.0.1`.
