// Service addresses for the account hub.
// The defaults are the real services. A test or a local mock can point them
// somewhere else through localStorage ("zstream.endpoints.v1").
export const ENDPOINTS = {
  catflix: "https://backend.catflix.mov",
  meowtv: "https://api.meowtv.ru",
};

export function endpoint(name) {
  try {
    const raw = localStorage.getItem("zstream.endpoints.v1");
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o[name] === "string" && /^https?:\/\//i.test(o[name])) return o[name].replace(/\/+$/, "");
    }
  } catch {}
  return ENDPOINTS[name] || "";
}
