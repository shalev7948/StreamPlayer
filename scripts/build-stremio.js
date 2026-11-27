const fs = require("fs");
const path = require("path");

const root = process.cwd();
const catalogPath = path.join(root, "data", "catalog.json");
const outputRoot = path.join(root, "stremio");
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
const animeList = Array.isArray(catalog.anime) ? catalog.anime : [];

fs.rmSync(outputRoot, { recursive: true, force: true });

function writeJson(relativePath, value) {
  const file = path.join(outputRoot, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}
function safeSlug(value, index) {
  const slug = String(value || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return slug || ("series-" + (index + 1));
}
function safeUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

const manifest = {
  id: "com.shalev7948.streamplayer",
  version: "1.0.0",
  name: "StreamPlayer Anime",
  description: "Anime catalog from StreamPlayer",
  resources: ["catalog", "meta", "stream"],
  types: ["series"],
  catalogs: [{ type: "series", id: "streamplayer-anime", name: "StreamPlayer" }],
  idPrefixes: ["sp_"]
};
writeJson("manifest.json", manifest);

const metas = [];
const usedIds = new Set();
animeList.forEach((anime, index) => {
  if (!anime || !anime.title) return;
  let slug = safeSlug(anime.id, index);
  while (usedIds.has(slug)) slug += "-" + (index + 1);
  usedIds.add(slug);
  const seriesId = "sp_" + slug;
  const episodes = (Array.isArray(anime.episodes) ? anime.episodes : [])
    .map((episode) => ({
      season: Math.max(1, Number(episode.season) || 1),
      episode: Math.max(1, Number(episode.episode) || 1),
      title: String(episode.title || ("פרק " + (Number(episode.episode) || 1))),
      url: safeUrl(episode.url)
    }))
    .filter((episode) => episode.url)
    .sort((a, b) => a.season - b.season || a.episode - b.episode);

  metas.push({
    id: seriesId,
    type: "series",
    name: String(anime.title),
    ...(anime.poster ? { poster: String(anime.poster) } : {}),
    ...(anime.description ? { description: String(anime.description) } : {})
  });

  const videos = episodes.map((episode) => {
    const videoId = seriesId + "_" + episode.season + "_" + episode.episode;
    writeJson("stream/series/" + videoId + ".json", {
      streams: [{ url: episode.url, title: episode.title }]
    });
    return {
      id: videoId,
      title: episode.title,
      season: episode.season,
      episode: episode.episode
    };
  });

  writeJson("meta/series/" + seriesId + ".json", {
    meta: {
      id: seriesId,
      type: "series",
      name: String(anime.title),
      ...(anime.poster ? { poster: String(anime.poster) } : {}),
      ...(anime.description ? { description: String(anime.description) } : {}),
      videos
    }
  });
});

writeJson("catalog/series/streamplayer-anime.json", { metas });
console.log("Built static Stremio catalog:", metas.length, "series");
