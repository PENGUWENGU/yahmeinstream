"""Scrape anime episode sources from miruro.cx.

How miruro.cx gets its sources (what this script repeats):

1. Search:   GET /search?q=<query>            (server-rendered SvelteKit page)
2. Watch:    GET /watch/<mediaId>/<slug>?ep=<n>&audio=<sub|dub>
   (server-rendered SvelteKit page)
3. The watch page ships the complete source payload for the episode in its
   streamed SvelteKit data, as `resolve(...)` -> (function(a,b,c,d){...}):
     payload.providerOrder
     payload.tracks[].track            "ssub", "sub", "dub"
     payload.tracks[].providers[].provider   "sun", "bee", "hop", "bun", ...
       .skipTimes                      intro / outro ranges
       .servers[].server, .headers     e.g. Origin/Referer per server
       .servers[].streams[].url        HLS .m3u8 URLs
       .subtitles[]                    .vtt subtitle tracks (English/Spanish kept)
       .thumbnails, .downloads
4. In the browser, the player (strm.cx embed script) plays those URLs through
   the keeply.top proxies: /pl.m3u8, /seg.jpg, /sub.vtt, with the target URL
   and Referer XORed with the PUBLIC_PROXY_OBF_KEY and base64url-encoded.
5. The live JSON endpoint the page calls on episode change is
   GET /api/sources?id=<mediaId>&n=<episode>. Cloudflare answers 403 to
   non-browser clients for /api/*, so this script reads the same data from
   the watch page HTML instead.

Usage:
  python scrape_miruro.py search "one piece"
  python scrape_miruro.py sources --title "one piece" --episode 1
  python scrape_miruro.py sources --id <mediaId> --slug one-piece --episode 1 --audio sub
  python scrape_miruro.py episodes --title "one piece"
  ... add --output file.json to save the result
"""

import argparse
import json
import re
import sys

import requests

BASE = "https://miruro.cx"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
HEADERS = {
    "User-Agent": UA,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}
TIMEOUT = 40
BS = chr(92)


def fetch(url):
    r = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
    r.raise_for_status()
    r.encoding = "utf-8"
    return r.text


# ---------------------------------------------------------------------------
# Small parser for the JavaScript literal subset used by SvelteKit's streamed
# data (unquoted keys, single/double/backtick strings, references to arrays).
# ---------------------------------------------------------------------------

class JSParser:
    def __init__(self, text, env=None):
        self.s = text
        self.i = 0
        self.env = env or {}

    def ws(self):
        while self.i < len(self.s) and self.s[self.i] in " \t\r\n":
            self.i += 1

    def value(self):
        self.ws()
        c = self.s[self.i]
        if c == "{":
            return self.obj()
        if c == "[":
            return self.arr()
        if c in ('"', "'", "`"):
            return self.string()
        if c == "-" or c.isdigit():
            return self.number()
        m = re.match(r"[A-Za-z_$][A-Za-z0-9_$]*", self.s[self.i:])
        if not m:
            raise ValueError("unexpected %r at %d" % (c, self.i))
        name = m.group(0)
        self.i += len(name)
        if name == "true":
            return True
        if name == "false":
            return False
        if name in ("null", "undefined"):
            return None
        if name == "void":
            self.value()
            return None
        self.ws()
        if self.i < len(self.s) and self.s[self.i] == ".":
            parts = [name]
            while self.i < len(self.s) and self.s[self.i] == ".":
                self.i += 1
                mm = re.match(r"[A-Za-z_$][A-Za-z0-9_$]*", self.s[self.i:])
                parts.append(mm.group(0))
                self.i += len(mm.group(0))
            cur = self.env
            for p in parts:
                cur = cur[p] if isinstance(cur, dict) else cur[int(p)]
            return cur
        if self.i < len(self.s) and self.s[self.i] == "[":
            self.i += 1
            idx = self.value()
            self.ws()
            self.i += 1
            cur = self.env.get(name)
            if isinstance(cur, list):
                return cur[int(idx)] if int(idx) < len(cur) else None
            return cur[idx] if isinstance(cur, dict) else None
        return self.env.get(name)

    def string(self):
        s = self.s
        q = s[self.i]
        self.i += 1
        out = []
        while True:
            c = s[self.i]
            if c == BS:
                n = s[self.i + 1]
                simple = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v"}
                if n in simple:
                    out.append(simple[n])
                    self.i += 2
                elif n == "u":
                    if s[self.i + 2] == "{":
                        j = s.index("}", self.i)
                        out.append(chr(int(s[self.i + 3:j], 16)))
                        self.i = j + 1
                    else:
                        out.append(chr(int(s[self.i + 2:self.i + 6], 16)))
                        self.i += 6
                elif n == "\n":
                    self.i += 2
                else:
                    out.append(n)
                    self.i += 2
                continue
            if c == q:
                self.i += 1
                break
            out.append(c)
            self.i += 1
        return "".join(out)

    def number(self):
        m = re.match(r"-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", self.s[self.i:])
        t = m.group(0)
        self.i += len(t)
        return float(t) if any(ch in t for ch in ".eE") else int(t)

    def key(self):
        self.ws()
        c = self.s[self.i]
        if c in ('"', "'", "`"):
            return self.string()
        m = re.match(r"[A-Za-z0-9_$]+", self.s[self.i:])
        if not m:
            raise ValueError("bad key at %d: %r" % (self.i, self.s[self.i:self.i + 30]))
        self.i += len(m.group(0))
        return m.group(0)

    def obj(self):
        self.i += 1
        out = {}
        while True:
            self.ws()
            if self.s[self.i] == "}":
                self.i += 1
                break
            k = self.key()
            self.ws()
            if self.s[self.i] != ":":
                raise ValueError("expected ':' at %d: %r" % (self.i, self.s[self.i:self.i + 30]))
            self.i += 1
            out[k] = self.value()
            self.ws()
            if self.s[self.i] == ",":
                self.i += 1
            elif self.s[self.i] == "}":
                self.i += 1
                break
        return out

    def arr(self):
        self.i += 1
        out = []
        while True:
            self.ws()
            if self.s[self.i] == "]":
                self.i += 1
                break
            out.append(self.value())
            self.ws()
            if self.s[self.i] == ",":
                self.i += 1
            elif self.s[self.i] == "]":
                self.i += 1
                break
        return out

    def skip_statement(self):
        depth = 0
        s = self.s
        while self.i < len(s):
            c = s[self.i]
            if c in ('"', "'", "`"):
                self.string()
                continue
            if c in "([{":
                depth += 1
            elif c in ")]}":
                if depth == 0:
                    return
                depth -= 1
            elif c == ";" and depth == 0:
                self.i += 1
                return
            self.i += 1


def run_streamed_function(body, args_env):
    """Run the assignments + return of a devalue (function(a,b,c,d){...}) body."""
    p = JSParser(body, args_env)
    while True:
        p.ws()
        if p.i >= len(body):
            return None
        if body.startswith("return", p.i):
            p.i += 6
            return p.value()
        m = re.match(r"([A-Za-z_$][A-Za-z0-9_$]*)\s*[.\[]", body[p.i:])
        if not m:
            p.skip_statement()
            continue
        name = m.group(1)
        p.i += len(m.group(0)) - 1
        cur = args_env.get(name)
        while True:
            p.ws()
            if p.i < len(body) and body[p.i] == "[":
                p.i += 1
                idx = p.value()
                p.ws()
                p.i += 1
                if p.i < len(body) and body[p.i] == "=":
                    p.i += 1
                    val = p.value()
                    if isinstance(args_env.get(name), list):
                        args_env[name][int(idx)] = val
                    p.ws()
                    if p.i < len(body) and body[p.i] == ";":
                        p.i += 1
                    break
                p.skip_statement()
                break
            if p.i < len(body) and body[p.i] == ".":
                p.i += 1
                prop = p.key()
                if p.i < len(body) and body[p.i] == "=":
                    p.i += 1
                    val = p.value()
                    if isinstance(cur, dict):
                        cur[prop] = val
                    p.ws()
                    if p.i < len(body) and body[p.i] == ";":
                        p.i += 1
                    break
                cur = cur.get(prop) if isinstance(cur, dict) else None
                continue
            p.skip_statement()
            break


def find_match(text, start, open_ch, close_ch):
    """Return the index of the char that closes text[start] (skipping JS strings)."""
    depth = 0
    instr = None
    esc = False
    for p in range(start, len(text)):
        c = text[p]
        if instr:
            if esc:
                esc = False
            elif c == BS:
                esc = True
            elif c == instr:
                instr = None
            continue
        if c in ('"', "'", "`"):
            instr = c
        elif c == open_ch:
            depth += 1
        elif c == close_ch:
            depth -= 1
            if depth == 0:
                return p
    return -1


def parse_arg(tok):
    """Parse one literal argument of a streamed devalue function call."""
    tok = tok.strip()
    if tok == "{}":
        return {}
    if tok == "[]":
        return []
    m = re.fullmatch(r"Array\((\d+)\)", tok)
    if m:
        return [None] * int(m.group(1))
    if tok in ("null", "undefined", "void 0"):
        return None
    if tok == "true":
        return True
    if tok == "false":
        return False
    if re.fullmatch(r"-?\d+(?:\.\d+)?", tok):
        return float(tok) if "." in tok else int(tok)
    return JSParser(tok).value()


def extract_resolved(html, marker, start=0):
    """Find `resolve(N, () => (function(a,b,c,d){...}(args)))` containing marker.

    Returns the value produced by the streamed function, or None.
    """
    i = html.find(marker, start)
    if i == -1:
        return None
    r = html.rfind("resolve(", max(0, i - 60000), i)
    k = html.rfind("(function(", r, i)
    if r == -1 or k == -1:
        return None
    open_paren = html.index("(", k + 1)          # the parameter list
    body_open = html.index("{", open_paren)
    params = [x.strip() for x in html[open_paren + 1:html.index(")", open_paren)].split(",")]

    end = find_match(html, body_open, "{", "}")  # closing brace of the function body
    if end == -1:
        return None
    body = html[body_open + 1:end]

    # Arguments of the call, e.g. (Array(2),"https://...m3u8",Array(2),{}).
    p = end + 1
    while p < len(html) and html[p] in " \t\r\n":
        p += 1
    if p >= len(html) or html[p] != "(":
        return None
    args_end = find_match(html, p, "(", ")")
    if args_end == -1:
        return None
    args = [parse_arg(tok) for tok in split_top_level(html[p + 1:args_end])]
    env = {name: (args[idx] if idx < len(args) else None) for idx, name in enumerate(params)}
    return run_streamed_function(body, env)


def split_top_level(text):
    """Split an array/object body on top-level commas."""
    parts = []
    depth = 0
    instr = None
    esc = False
    cur = []
    for c in text:
        if instr:
            cur.append(c)
            if esc:
                esc = False
            elif c == BS:
                esc = True
            elif c == instr:
                instr = None
            continue
        if c in ('"', "'", "`"):
            instr = c
            cur.append(c)
        elif c in "([{":
            depth += 1
            cur.append(c)
        elif c in ")]}":
            depth -= 1
            cur.append(c)
        elif c == "," and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(c)
    if "".join(cur).strip():
        parts.append("".join(cur).strip())
    return parts


# ---------------------------------------------------------------------------
# miruro.cx scraping
# ---------------------------------------------------------------------------

def search(query, limit=20):
    """Search miruro.cx through its server-rendered /search page."""
    html = fetch(f"{BASE}/search?q={requests.utils.quote(query)}")
    slugs = dict(re.findall(r'href="/info/([A-Za-z0-9_-]+)/([a-z0-9-]+)"', html))
    marker = '{type:"data",data:{mode:"anime",items:['
    i = html.find(marker)
    results = []
    if i != -1:
        arr_start = html.index("[", i + len(marker) - 1)
        end = find_match(html, arr_start, "[", "]")
        for chunk in split_top_level(html[arr_start + 1:end]):
            if not chunk.startswith("{"):
                continue
            try:
                item = JSParser(chunk).value()
            except ValueError:
                continue
            results.append(normalize_search_item(item, slugs))
    return results[:limit]


def normalize_search_item(item, slugs):
    title = item.get("title") or {}
    ext = item.get("external_ids") or item.get("externalIds") or {}
    counts = item.get("episode_counts") or item.get("episodeCounts") or {}
    media_id = item.get("id")
    return {
        "id": media_id,
        "slug": slugs.get(media_id),
        "title_romaji": title.get("romaji"),
        "title_english": title.get("english"),
        "title_native": title.get("native"),
        "format": item.get("format"),
        "status": item.get("status"),
        "year": item.get("season_year") or item.get("seasonYear"),
        "episode_count": item.get("episode_count") if item.get("episode_count") is not None else item.get("episodeCount"),
        "episode_counts": counts or None,
        "anilist_id": (ext.get("anilist") or [None])[0],
        "tmdb_tv_id": (ext.get("tmdb_tv") or [None])[0],
        "description": item.get("description"),
    }


def fetch_watch(media_id, slug, episode, audio="sub"):
    url = f"{BASE}/watch/{media_id}/{slug}?ep={episode}&audio={audio}"
    return url, fetch(url)


def get_episodes(html):
    data = extract_resolved(html, "return [{episodes:")
    if isinstance(data, list) and data:
        return data[0].get("episodes", [])
    return []


def get_sources_payload(html):
    data = extract_resolved(html, "return [{episodeNumber:")
    if isinstance(data, list) and data:
        return data[0]
    return None


WANTED_SUBTITLE_LANGS = {"en", "es", "sp"}


def keep_subtitle(sub):
    """Keep only English and Spanish subtitle tracks."""
    if not isinstance(sub, dict):
        return False
    code = str(sub.get("language") or "").strip().lower().replace("_", "-").split("-")[0]
    if code in WANTED_SUBTITLE_LANGS:
        return True
    label = str(sub.get("label") or "").strip().lower()
    return label.startswith(("english", "spanish", "español", "espanol"))


def flatten_sources(payload):
    """Reduce the miruro payload to a compact, readable structure."""
    out = []
    for track in payload.get("tracks", []):
        providers = []
        for prov in track.get("providers", []):
            servers = []
            for srv in prov.get("servers", []):
                streams = []
                for st in srv.get("streams") or []:
                    if st.get("url"):
                        streams.append({
                            "url": st["url"],
                            "format": st.get("format"),
                            "quality": st.get("quality"),
                            "resolution": st.get("resolution"),
                            "codec": st.get("codec"),
                        })
                servers.append({
                    "server": srv.get("server"),
                    "headers": srv.get("headers"),
                    "embed": srv.get("embed"),
                    "streams": streams,
                })
            skip = prov.get("skipTimes")
            skip_out = {}
            if isinstance(skip, dict):
                for k, v in skip.items():
                    if isinstance(v, list) and v and isinstance(v[0], dict):
                        skip_out[k] = v[0]
                    elif isinstance(v, dict):
                        skip_out[k] = v
            elif isinstance(skip, list):
                for item in skip:
                    if isinstance(item, dict) and item.get("kind"):
                        skip_out[item["kind"]] = item
            providers.append({
                "provider": prov.get("provider"),
                "skip_times": skip_out or None,
                "servers": servers,
                "subtitles": [s for s in (prov.get("subtitles") or []) if keep_subtitle(s)],
                "thumbnails": prov.get("thumbnails"),
                "downloads": prov.get("downloads") or [],
            })
        out.append({"track": track.get("track"), "providers": providers})
    return {
        "provider_order": payload.get("providerOrder"),
        "tracks": out,
    }


def pick_result(results, title):
    """Choose the best search result for a human-entered title."""
    q = title.strip().lower()
    for r in results:
        for key in ("title_english", "title_romaji", "title_native"):
            if (r.get(key) or "").lower() == q:
                return r
    for r in results:
        for key in ("title_english", "title_romaji"):
            if q in (r.get(key) or "").lower():
                return r
    return results[0] if results else None


def cmd_search(args):
    for r in search(args.query):
        print(
            f"{r['id']}  {r['slug'] or '-':<40}  {r['title_romaji'] or '-'} | "
            f"{r['title_english'] or '-'} ({r['year'] or '?'}, {r['format'] or '?'})"
        )


def resolve_media(args):
    if args.id:
        return {"id": args.id, "slug": args.slug, "title_romaji": args.title, "title_english": args.title}
    if not args.title:
        sys.exit("Give --id/--slug or --title (or use 'search')")
    results = search(args.title)
    if not results:
        sys.exit(f"No search results for {args.title!r}")
    best = pick_result(results, args.title)
    if not best.get("slug"):
        sys.exit("Search result has no slug")
    return best


def cmd_sources(args):
    media = resolve_media(args)
    if not media.get("slug"):
        sys.exit("Need --slug with --id")
    url, html = fetch_watch(media["id"], media["slug"], args.episode, args.audio)
    payload = get_sources_payload(html)
    if not payload:
        sys.exit("No source payload found in the watch page")
    episodes = get_episodes(html)
    result = {
        "site": "miruro.cx",
        "watch_url": url,
        "media": {
            "id": media["id"],
            "slug": media["slug"],
            "title_romaji": media.get("title_romaji"),
            "title_english": media.get("title_english"),
        },
        "episode_number": payload.get("episodeNumber"),
        "episode_title": next((e.get("title") for e in episodes if e.get("number") == payload.get("episodeNumber")), None),
        "episodes_available": len(episodes),
        "audio_requested": args.audio,
        "source": flatten_sources(payload),
    }
    total = sum(len(s["streams"]) for t in result["source"]["tracks"] for p in t["providers"] for s in p["servers"])
    print(f"{url}", file=sys.stderr)
    print(f"Episode {result['episode_number']}: {len(result['source']['tracks'])} tracks, {total} stream URLs", file=sys.stderr)
    for t in result["source"]["tracks"]:
        print(f"  track {t['track']}: " + ", ".join(p["provider"] for p in t["providers"]), file=sys.stderr)
    if args.output:
        with open(args.output, "w", encoding="utf-8") as fh:
            json.dump(result, fh, ensure_ascii=False, indent=2)
        print(f"Wrote {args.output}", file=sys.stderr)
    else:
        print(json.dumps(result, ensure_ascii=False, indent=2))


def cmd_episodes(args):
    media = resolve_media(args)
    if not media.get("slug"):
        sys.exit("Need --slug with --id")
    url, html = fetch_watch(media["id"], media["slug"], args.episode, args.audio)
    eps = get_episodes(html)
    for e in eps:
        print(f"{e.get('number')}\t{e.get('title')}\t{e.get('airDate')}")
    print(f"({len(eps)} episodes)", file=sys.stderr)


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Scrape miruro.cx episode sources")
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("search", help="search miruro.cx and list results")
    s.add_argument("query")
    s.set_defaults(func=cmd_search)

    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--title", help="title to search for and use as the media")
    common.add_argument("--id", help="miruro media id (from search)")
    common.add_argument("--slug", help="miruro slug (from search)")
    common.add_argument("--episode", type=int, default=1)
    common.add_argument("--audio", default="sub", choices=["sub", "dub"])
    common.add_argument("--output", "-o")

    s = sub.add_parser("sources", parents=[common], help="get episode sources (streams, subtitles, headers)")
    s.set_defaults(func=cmd_sources)

    s = sub.add_parser("episodes", parents=[common], help="list episodes for a title")
    s.set_defaults(func=cmd_episodes)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
