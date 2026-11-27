const CATALOG_URL = "https://raw.githubusercontent.com/shalev7948/StreamPlayer/main/data/catalog.json";

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  res.end(JSON.stringify(body));
}

async function readCatalog() {
  const response = await fetch(CATALOG_URL, { headers: { "Accept": "application/json" } });
  if (!response.ok) throw new Error("Catalog unavailable (" + response.status + ")");
  const data = await response.json();
  return (Array.isArray(data.anime) ? data.anime : []).filter(
    (anime) => anime && typeof anime.id === "string" && /[a-z]/i.test(anime.id) && anime.title
  );
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.end();
  }
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });

  try {
    const route = String(req.query.path || "").replace(/^\/+|\/+$/g, "");
    if (route === "manifest.json") {
      return send(res, 200, {
        id: "com.shalev7948.streamplayer",
        version: "1.0.0",
        name: "StreamPlayer Anime",
        description: "Anime catalog from StreamPlayer",
        resources: ["catalog", "meta", "stream"],
        types: ["series"],
        catalogs: [{ type: "series", id: "streamplayer-anime", name: "StreamPlayer" }],
        idPrefixes: ["sp:"]
      });
    }

    const catalogMatch = route.match(/^catalog\/series\/([^/]+)\.json$/);
    if (catalogMatch && catalogMatch[1] === "streamplayer-anime") {
      const anime = await readCatalog();
      return send(res, 200, {
        metas: anime.map((a) => ({
          id: "sp:" + a.id,
          type: "series",
          name: a.title,
          ...(a.poster ? { poster: a.poster } : {}),
          ...(a.description ? { description: a.description } : {})
        }))
      });
    }

    const metaMatch = route.match(/^meta\/series\/(.+)\.json$/);
    if (metaMatch) {
      const rawId = decodeURIComponent(metaMatch[1]);
      const id = rawId.replace(/^sp:/, "");
      const anime = await readCatalog();
      const item = anime.find((a) => a.id === id);
      if (!item) return send(res, 200, { meta: null });
      const episodes = Array.isArray(item.episodes) ? item.episodes : [];
      return send(res, 200, {
        meta: {
          id: "sp:" + item.id,
          type: "series",
          name: item.title,
          ...(item.poster ? { poster: item.poster } : {}),
          ...(item.description ? { description: item.description } : {}),
          videos: episodes.map((ep) => ({
            id: "sp:" + item.id + ":" + ep.season + ":" + ep.episode,
            title: ep.title || ("Episode " + ep.episode),
            season: Number(ep.season) || 1,
            episode: Number(ep.episode) || 1
          }))
        }
      });
    }

    const streamMatch = route.match(/^stream\/series\/(.+)\.json$/);
    if (streamMatch) {
      const rawId = decodeURIComponent(streamMatch[1]);
      const parts = rawId.split(":");
      if (parts.length !== 4 || parts[0] !== "sp") return send(res, 200, { streams: [] });
      const [, slug, season, episode] = parts;
      const anime = await readCatalog();
      const item = anime.find((a) => a.id === slug);
      const ep = item && Array.isArray(item.episodes)
        ? item.episodes.find((x) => String(x.season) === season && String(x.episode) === episode)
        : null;
      return send(res, 200, {
        streams: ep && ep.url ? [{ url: ep.url, title: ep.title || ("Episode " + episode) }] : []
      });
    }

    return send(res, 404, { error: "Not found" });
  } catch (error) {
    return send(res, 500, { error: error && error.message ? error.message : "Internal server error" });
  }
};
