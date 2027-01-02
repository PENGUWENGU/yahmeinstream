// TMDB catalog client (same public client key the MeowTV site embeds).
// Catalog, metadata, images and search come from TMDB; streams come from the
// Miruro / MeowTV / Catflix resolvers.
import { httpJson } from "./api.js";

export const TMDB_KEY = "adc48d20c0956934fb224de5c40bb85d";
const BASE = "https://api.themoviedb.org/3";

export const img = (path, size = "w500") => (path ? `https://image.tmdb.org/t/p/${size}${path}` : "");

async function get(path, params = {}) {
  const url = new URL(BASE + path);
  url.searchParams.set("api_key", TMDB_KEY);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  return httpJson(url.href, { headers: { accept: "application/json" } });
}

export const tmdb = {
  trending: (page = 1) => get("/trending/all/week", { page }),
  trendingDay: (page = 1) => get("/trending/all/day", { page }),
  genres: (type) => get(`/genre/${type === "tv" ? "tv" : "movie"}/list`),
  /** Filtered catalog browse, like the Discover pages on Catflix and MeowTV. */
  discover: (type, params = {}) => get(`/discover/${type === "tv" ? "tv" : "movie"}`, { include_adult: false, ...params }),
  nowPlaying: (page = 1) => get("/movie/now_playing", { page }),
  upcomingMovies: (page = 1) => get("/movie/upcoming", { page }),
  popularMovies: (page = 1) => get("/movie/popular", { page }),
  popularTv: (page = 1) => get("/tv/popular", { page }),
  topRatedMovies: (page = 1) => get("/movie/top_rated", { page }),
  topRatedTv: (page = 1) => get("/tv/top_rated", { page }),
  animeTv: (page = 1) =>
    get("/discover/tv", {
      with_genres: 16,
      with_origin_country: "JP",
      sort_by: "popularity.desc",
      "vote_count.gte": 10,
      page,
    }),
  animeTop: (page = 1) =>
    get("/discover/tv", {
      with_genres: 16,
      with_origin_country: "JP",
      sort_by: "vote_average.desc",
      "vote_count.gte": 200,
      page,
    }),
  animeMovies: (page = 1) =>
    get("/discover/movie", {
      with_genres: 16,
      with_original_language: "ja",
      sort_by: "popularity.desc",
      "vote_count.gte": 10,
      page,
    }),
  search: (query) => get("/search/multi", { query, include_adult: false }),
  tv: (id) => get(`/tv/${id}`),
  detail: (type, id) => get(`/${type}/${id}`, { append_to_response: "external_ids,credits,recommendations" }),
  collection: (id) => get(`/collection/${id}`),
  images: (type, id) => get(`/${type}/${id}/images`, { include_image_language: "en,null" }),
  person: (id) => get(`/person/${id}`, { append_to_response: "combined_credits,external_ids" }),
  season: (id, n) => get(`/tv/${id}/season/${n}`),
  aggregateCredits: (id) => get(`/tv/${id}/aggregate_credits`),
  externalIds: (type, id) => get(`/${type}/${id}/external_ids`),
};

/**
 * Anime = Animation genre (16) and Japanese original language or a Japanese
 * production country. TMDB lists some anime (Cyberpunk: Edgerunners) as English
 * with Japan as a co-producer, so the language check alone is not enough.
 */
export function isAnimeMeta(raw) {
  if (!raw || typeof raw !== "object") return false;
  const genreIds = Array.isArray(raw.genre_ids) ? raw.genre_ids : (raw.genres || []).map((g) => (g && typeof g === "object" ? g.id : g));
  if (!genreIds.some((id) => Number(id) === 16)) return false;
  if (String(raw.original_language || "").toLowerCase() === "ja") return true;
  const countries = []
    .concat(Array.isArray(raw.origin_country) ? raw.origin_country : [])
    .concat(
      Array.isArray(raw.production_countries)
        ? raw.production_countries.map((c) => (c && typeof c === "object" ? c.iso_3166_1 : c))
        : []
    );
  return countries.some((c) => String(c || "").toUpperCase() === "JP");
}

/**
 * Turn a TMDB movie/TV object into the app's compact card / detail item.
 */
export function normalizeItem(raw, fallbackType) {
  if (!raw || raw.media_type === "person") return null;
  const type =
    raw.media_type === "tv" || raw.media_type === "movie"
      ? raw.media_type
      : fallbackType || (raw.first_air_date || raw.name ? "tv" : "movie");
  const title = raw.title || raw.name || raw.original_title || raw.original_name || "Untitled";
  const date = raw.release_date || raw.first_air_date || "";
  const isAnime = isAnimeMeta(raw);
  return {
    key: `tmdb:${type}:${raw.id}`,
    source: "tmdb",
    id: raw.id,
    type,
    title,
    originalTitle: raw.original_title || raw.original_name || "",
    date,
    year: date ? Number(String(date).slice(0, 4)) || null : null,
    rating: raw.vote_average ? Math.round(raw.vote_average * 10) / 10 : null,
    posterPath: raw.poster_path || "",
    backdropPath: raw.backdrop_path || "",
    poster: img(raw.poster_path, "w342"),
    backdrop: img(raw.backdrop_path, "w1280"),
    overview: raw.overview || "",
    isAnime,
    miruro: null,
  };
}

/** TMDB list response -> normalized items (drops people and untitled rows). */
export function normalizeList(res) {
  return ((res && res.results) || []).map((r) => normalizeItem(r)).filter(Boolean);
}

/** TV seasons list [{season_number, name, episode_count, poster}] sorted ascending. */
export function seasonsOf(detail) {
  const list = (detail && detail.seasons) || [];
  return list
    .filter((s) => s && s.season_number > 0 && s.episode_count > 0)
    .sort((a, b) => a.season_number - b.season_number)
    .map((s) => ({
      number: s.season_number,
      name: s.name || `Season ${s.season_number}`,
      episodeCount: s.episode_count,
      airDate: s.air_date || "",
    }));
}

export function metaLine(item) {
  const parts = [];
  if (item.year) parts.push(item.year);
  if (item.rating) parts.push(`★ ${item.rating}`);
  if (item.type === "tv") parts.push("TV Series");
  else if (item.type === "movie") parts.push("Movie");
  if (item.isAnime) parts.push("Anime");
  return parts.join("  ·  ");
}
