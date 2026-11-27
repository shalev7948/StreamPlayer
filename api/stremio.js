const CATALOG_URL = "https://raw.githubusercontent.com/shalev7948/StreamPlayer/main/data/catalog.json";
const PREFIX = "sp_";

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30");
  res.end(JSON.stringify(body));
}
async function readCatalog() {
  const response = await fetch(CATALOG_URL, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Catalog unavailable (" + response.status + ")");
  const data = await response.json();
  return (Array.isArray(data.anime) ? data.anime : []).filter(a => a && a.title && typeof a.id === "string" && a.id.trim());
}
function slugFor(id, index, used) {
  let slug = String(id || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || ("series-" + (index + 1));
  while (used.has(slug)) slug += "-" + (index + 1);
  used.add(slug);
  return slug;
}
function validUrl(value) {
  try { const u = new URL(String(value || "")); return u.protocol === "https:" || u.protocol === "http:"; }
  catch { return false; }
}
module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") { res.statusCode = 204; res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS"); res.setHeader("Access-Control-Allow-Headers", "Content-Type"); return res.end(); }
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  try {
    const route = String(req.query.path || "").replace(/^\/+|\/+$/g, "");
    const anime = await readCatalog();
    if (route === "manifest.json") {
      return send(res, 200, {
        id: "com.shalev7948.streamplayer", version: "1.1.0", name: "StreamPlayer Anime",
        description: "Anime catalog from StreamPlayer", resources: ["catalog", "meta", "stream"],
        types: ["series"], catalogs: [{ type: "series", id: "streamplayer-anime", name: "StreamPlayer" }],
        idPrefixes: [PREFIX]
      });
    }
    const used = new Set();
    const normalized = anime.map((item, index) => ({ item, slug: slugFor(item.id, index, used) }));
    if (route === "catalog/series/streamplayer-anime.json") {
      return send(res, 200, { metas: normalized.map(({item, slug}) => ({
        id: PREFIX + slug, type: "series", name: item.title,
        ...(validUrl(item.poster) ? { poster: item.poster } : {}),
        ...(item.description ? { description: item.description } : {})
      })) });
    }
    const metaMatch = route.match(/^meta\/series\/(.+)\.json$/);
    if (metaMatch) {
      const id = decodeURIComponent(metaMatch[1]);
      const found = normalized.find(x => PREFIX + x.slug === id);
      if (!found) return send(res, 200, { meta: null });
      const { item, slug } = found;
      const episodes = (Array.isArray(item.episodes) ? item.episodes : []).filter(ep => validUrl(ep.url));
      return send(res, 200, { meta: {
        id: PREFIX + slug, type: "series", name: item.title,
        ...(validUrl(item.poster) ? { poster: item.poster } : {}),
        ...(item.description ? { description: item.description } : {}),
        videos: episodes.map(ep => ({
          id: PREFIX + slug + "_" + (Math.max(1, Number(ep.season) || 1)) + "_" + (Math.max(1, Number(ep.episode) || 1)),
          title: ep.title || ("פרק " + ep.episode),
          season: Math.max(1, Number(ep.season) || 1), episode: Math.max(1, Number(ep.episode) || 1)
        }))
      }});
    }
    const streamMatch = route.match(/^stream\/series\/(.+)\.json$/);
    if (streamMatch) {
      const parts = decodeURIComponent(streamMatch[1]).match(/^sp_(.+)_([0-9]+)_([0-9]+)$/);
      if (!parts) return send(res, 200, { streams: [] });
      const [, slug, season, episode] = parts;
      const found = normalized.find(x => x.slug === slug);
      const ep = found && (Array.isArray(found.item.episodes) ? found.item.episodes : []).find(x => Number(x.season || 1) === Number(season) && Number(x.episode) === Number(episode) && validUrl(x.url));
      return send(res, 200, { streams: ep ? [{ url: ep.url, title: ep.title || ("פרק " + episode) }] : [] });
    }
    return send(res, 404, { error: "Not found" });
  } catch (error) {
    return send(res, 500, { error: error && error.message ? error.message : "Internal server error" });
  }
};