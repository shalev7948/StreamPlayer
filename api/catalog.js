const OWNER = "shalev7948";
const REPO = "StreamPlayer";
const PATH = "data/catalog.json";
const API = "https://api.github.com/repos/" + OWNER + "/" + REPO + "/contents/" + PATH;

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", status === 200 && body && body.public ? "public, max-age=30, s-maxage=30" : "no-store");
  res.end(JSON.stringify(body));
}
function decodeContent(value) {
  return Buffer.from(value.replace(/\n/g, ""), "base64").toString("utf8");
}
function validUrl(value) {
  try { const u = new URL(String(value || "")); return u.protocol === "https:" || u.protocol === "http:"; }
  catch { return false; }
}
function auth(req) {
  const expected = process.env.ADMIN_API_KEY;
  const supplied = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  return Boolean(expected && supplied && supplied === expected);
}
async function github(method, body) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("Server is missing GITHUB_TOKEN");
  const headers = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const current = await fetch(API, { headers });
  if (!current.ok) throw new Error("GitHub catalog read failed: " + current.status);
  const file = await current.json();
  const catalog = JSON.parse(decodeContent(file.content));
  const result = await body(catalog);
  const encoded = Buffer.from(JSON.stringify(catalog, null, 2), "utf8").toString("base64");
  const saved = await fetch(API, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ message: "Update StreamPlayer catalog via API", content: encoded, sha: file.sha, branch: "main" }) });
  const data = await saved.json();
  if (!saved.ok) throw new Error(data.message || "GitHub catalog save failed");
  return result;
}
module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") { res.statusCode = 204; res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS"); res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization"); return res.end(); }
  if (req.method === "GET") {
    try {
      const r = await fetch("https://raw.githubusercontent.com/" + OWNER + "/" + REPO + "/main/" + PATH);
      if (!r.ok) return reply(res, 502, { error: "Catalog source unavailable" });
      const data = await r.json();
      return reply(res, 200, { public: true, anime: Array.isArray(data.anime) ? data.anime : [] });
    } catch (e) { return reply(res, 500, { error: e.message }); }
  }
  if (req.method !== "POST") return reply(res, 405, { error: "Method not allowed" });
  if (!auth(req)) return reply(res, 401, { error: "Unauthorized" });
  try {
    const input = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const action = String(input.action || "");
    const result = await github("PUT", async catalog => {
      if (!Array.isArray(catalog.anime)) catalog.anime = [];
      if (action === "createAnime") {
        const a = input.anime || {};
        const id = String(a.id || "").trim();
        const title = String(a.title || "").trim();
        if (!id || !title) throw new Error("Anime id and title are required");
        if (catalog.anime.some(x => x.id === id)) throw new Error("Anime already exists");
        const anime = { id, title, poster: validUrl(a.poster) ? a.poster : "", description: String(a.description || ""), episodes: [] };
        catalog.anime.push(anime); return { anime };
      }
      const anime = catalog.anime.find(x => x.id === input.id);
      if (!anime) throw new Error("Anime not found");
      if (!Array.isArray(anime.episodes)) anime.episodes = [];
      if (action === "updateAnime") {
        for (const key of ["title", "description"]) if (input.patch && typeof input.patch[key] === "string") anime[key] = input.patch[key];
        if (input.patch && validUrl(input.patch.poster)) anime.poster = input.patch.poster;
        return { anime };
      }
      if (action === "deleteAnime") {
        catalog.anime = catalog.anime.filter(x => x.id !== input.id);
        return { deleted: input.id, note: "Video files in GitHub Releases were not deleted." };
      }
      if (action === "addEpisode") {
        const e = input.episode || {};
        if (!validUrl(e.url)) throw new Error("A valid episode URL is required");
        const season = Math.max(1, Number(e.season) || 1), episode = Math.max(1, Number(e.episode) || 1);
        const item = { season, episode, title: String(e.title || ("פרק " + episode)), url: e.url, fileName: String(e.fileName || "") };
        const existing = anime.episodes.findIndex(x => Number(x.season) === season && Number(x.episode) === episode);
        if (existing >= 0) anime.episodes[existing] = item; else anime.episodes.push(item);
        return { episode: item };
      }
      if (action === "deleteEpisode") {
        const season = Number(input.season), episode = Number(input.episode);
        const before = anime.episodes.length;
        anime.episodes = anime.episodes.filter(x => !(Number(x.season) === season && Number(x.episode) === episode));
        if (before === anime.episodes.length) throw new Error("Episode not found");
        return { deleted: { season, episode } };
      }
      throw new Error("Unknown action");
    });
    return reply(res, 200, { success: true, ...result });
  } catch (e) { return reply(res, 400, { error: e.message || "Request failed" }); }
};