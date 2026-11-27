const OWNER = "shalev7948";
const REPO = "StreamPlayer";
const BRANCH = "main";
const CATALOG_PATH = "data/catalog.json";
const RELEASE_TAG = "streamplayer-videos";
const API_VERSION = "2022-11-28";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type",
  "Access-Control-Max-Age": "86400"
};
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const fail = (message, status = 400) => json({ ok: false, error: message }, status);
const utf8 = value => new TextEncoder().encode(value);
function bearer(request) {
  return (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
}
async function github(token, path, options = {}) {
  const response = await fetch("https://api.github.com" + path, {
    ...options,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": API_VERSION,
      ...(options.headers || {})
    }
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || "GitHub API error " + response.status);
    error.status = response.status;
    throw error;
  }
  return data;
}
async function readCatalog(token) {
  const data = await github(token, "/repos/" + OWNER + "/" + REPO + "/contents/" + CATALOG_PATH + "?ref=" + BRANCH);
  const binary = atob((data.content || "").replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const catalog = JSON.parse(new TextDecoder().decode(bytes));
  if (!catalog || !Array.isArray(catalog.anime)) throw new Error("Catalog schema mismatch: expected catalog.anime array");
  return { catalog, sha: data.sha };
}
async function writeCatalog(token, catalog, sha) {
  const bytes = utf8(JSON.stringify(catalog, null, 2) + "\n");
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return github(token, "/repos/" + OWNER + "/" + REPO + "/contents/" + CATALOG_PATH, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Update StreamPlayer catalog via Bot API",
      branch: BRANCH,
      sha,
      content: btoa(binary)
    })
  });
}
const slug = value => String(value || "").toLowerCase().normalize("NFKD")
  .replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const safeFile = value => String(value || "episode.mp4").replace(/[\\/\0]/g, "_")
  .replace(/[^\w.()\- א-ת]/g, "_").slice(0, 150) || "episode.mp4";
const requireNumber = (value, name) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(name + " must be a positive whole number");
  return n;
};
function makeAssetName(animeId, season, episode, filename) {
  const ext = (filename.match(/\.[a-z0-9]{1,8}$/i) || [".mp4"])[0].toLowerCase();
  return slug(animeId) + "-s" + season + "-e" + episode + "-" + crypto.randomUUID() + ext;
}
async function getOrCreateRelease(token) {
  try {
    return await github(token, "/repos/" + OWNER + "/" + REPO + "/releases/tags/" + RELEASE_TAG);
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  return github(token, "/repos/" + OWNER + "/" + REPO + "/releases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: RELEASE_TAG,
      name: "StreamPlayer Videos",
      body: "Video assets used by the StreamPlayer catalog.",
      draft: false,
      prerelease: false
    })
  });
}
async function listAssets(token, releaseId) {
  const assets = [];
  for (let page = 1; page <= 100; page++) {
    const batch = await github(token, "/repos/" + OWNER + "/" + REPO + "/releases/" + releaseId + "/assets?per_page=100&page=" + page);
    assets.push(...batch);
    if (batch.length < 100) break;
  }
  return assets;
}
async function deleteAsset(token, assetId) {
  return github(token, "/repos/" + OWNER + "/" + REPO + "/releases/assets/" + assetId, { method: "DELETE" });
}
async function handle(request) {
  if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
  const url = new URL(request.url);
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (request.method === "GET" && parts.length === 2 && parts[0] === "v1" && parts[1] === "health") {
    return json({ ok: true, service: "StreamPlayer Bot API", version: "3.0.0", storage: "GitHub Releases" });
  }
  if (parts[0] !== "v1") return fail("Unknown endpoint", 404);
  const token = bearer(request);
  if (!token) return fail("Missing GitHub token. Send Authorization: Bearer YOUR_GITHUB_TOKEN", 401);
  try {
    const loaded = await readCatalog(token);
    const catalog = loaded.catalog;
    const sha = loaded.sha;
    if (request.method === "GET" && parts.length === 2 && parts[1] === "anime") {
      return json({ ok: true, anime: catalog.anime });
    }
    if (request.method === "POST" && parts.length === 2 && parts[1] === "anime") {
      const body = await request.json();
      const title = String(body.title || "").trim();
      const id = slug(body.id || body.slug || title) || ("anime-" + crypto.randomUUID().slice(0, 8));
      if (!title || !id) return fail("title and id are required");
      if (catalog.anime.some(item => item.id === id)) return fail("Anime id already exists", 409);
      const anime = { id, title, poster: String(body.poster || ""), description: String(body.description || ""), episodes: [] };
      catalog.anime.push(anime);
      await writeCatalog(token, catalog, sha);
      return json({ ok: true, anime }, 201);
    }
    if (parts.length >= 3 && parts[1] === "anime") {
      const id = decodeURIComponent(parts[2]);
      const anime = catalog.anime.find(item => item.id === id);
      if (!anime) return fail("Anime not found", 404);
      if (request.method === "DELETE" && parts.length === 3) {
        const assets = (anime.episodes || []).filter(e => e.githubAssetId).map(e => e.githubAssetId);
        catalog.anime = catalog.anime.filter(item => item.id !== id);
        await writeCatalog(token, catalog, sha);
        for (const assetId of assets) { try { await deleteAsset(token, assetId); } catch {} }
        return json({ ok: true, deleted: id, deletedAssets: assets.length });
      }
      if (request.method === "POST" && parts.length === 4 && parts[3] === "episodes") {
        const body = await request.json();
        const season = requireNumber(body.season || 1, "season");
        const episodeNo = requireNumber(body.episode, "episode");
        const videoUrl = String(body.url || "");
        if (!/^https:\/\//i.test(videoUrl)) return fail("A valid HTTPS video URL is required");
        anime.episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
        const item = { season, episode: episodeNo, title: String(body.title || ("Episode " + episodeNo)), url: videoUrl, fileName: String(body.fileName || "") };
        const old = anime.episodes.find(e => Number(e.season) === season && Number(e.episode) === episodeNo);
        if (old) Object.assign(old, item); else anime.episodes.push(item);
        await writeCatalog(token, catalog, sha);
        return json({ ok: true, animeId: id, episode: item }, 201);
      }
      if (request.method === "POST" && parts.length === 4 && parts[3] === "uploads") {
        const body = await request.json();
        const fileSize = requireNumber(body.fileSize, "fileSize");
        const season = requireNumber(body.season || 1, "season");
        const episodeNo = requireNumber(body.episode, "episode");
        const filename = safeFile(body.fileName || body.filename);
        const release = await getOrCreateRelease(token);
        const name = makeAssetName(id, season, episodeNo, filename);
        const uploadUrl = release.upload_url.replace(/\{\?name,label\}$/, "") + "?name=" + encodeURIComponent(name);
        return json({
          ok: true, animeId: id, releaseId: release.id, releaseTag: RELEASE_TAG,
          uploadName: name, uploadUrl, fileSize,
          uploadMethod: "POST",
          uploadHeaders: { "Content-Type": String(body.contentType || "application/octet-stream") },
          instruction: "POST raw file bytes directly to uploadUrl with Authorization: Bearer YOUR_GITHUB_TOKEN."
        }, 201);
      }
      if (request.method === "POST" && parts.length === 5 && parts[3] === "uploads" && parts[4] === "complete") {
        const body = await request.json();
        const releaseId = requireNumber(body.releaseId, "releaseId");
        const name = String(body.uploadName || "");
        if (!name || !name.startsWith(slug(id) + "-s") || name.includes("/") || name.includes("..")) return fail("Invalid uploadName");
        const release = await github(token, "/repos/" + OWNER + "/" + REPO + "/releases/" + releaseId);
        if (release.tag_name !== RELEASE_TAG) return fail("Upload release does not match StreamPlayer release", 400);
        const assets = await listAssets(token, releaseId);
        const asset = assets.find(item => item.name === name && item.state === "uploaded");
        if (!asset) return fail("GitHub asset was not found or is not fully uploaded yet", 409);
        if (body.fileSize && Number(body.fileSize) !== asset.size) return fail("Uploaded asset size does not match fileSize", 409);
        const season = requireNumber(body.season || 1, "season");
        const episodeNo = requireNumber(body.episode, "episode");
        const filename = safeFile(body.fileName || name);
        const item = {
          season, episode: episodeNo, title: String(body.title || ("Episode " + episodeNo)),
          url: asset.browser_download_url, fileName: filename,
          githubAssetId: asset.id, githubReleaseId: releaseId
        };
        anime.episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
        const old = anime.episodes.find(e => Number(e.season) === season && Number(e.episode) === episodeNo);
        if (old) Object.assign(old, item); else anime.episodes.push(item);
        await writeCatalog(token, catalog, sha);
        if (old && old.githubAssetId && old.githubAssetId !== asset.id) { try { await deleteAsset(token, old.githubAssetId); } catch {} }
        return json({ ok: true, animeId: id, episode: item, size: asset.size }, 201);
      }
      if (request.method === "POST" && parts.length === 5 && parts[3] === "uploads" && parts[4] === "abort") {
        const body = await request.json();
        const releaseId = requireNumber(body.releaseId, "releaseId");
        const name = String(body.uploadName || "");
        if (!name.startsWith(slug(id) + "-s") || name.includes("/") || name.includes("..")) return fail("Invalid uploadName");
        const release = await github(token, "/repos/" + OWNER + "/" + REPO + "/releases/" + releaseId);
        if (release.tag_name !== RELEASE_TAG) return fail("Upload release does not match StreamPlayer release", 400);
        const assets = await listAssets(token, releaseId);
        const asset = assets.find(item => item.name === name);
        if (asset) await deleteAsset(token, asset.id);
        return json({ ok: true, aborted: true, deletedAsset: Boolean(asset) });
      }
      if (request.method === "DELETE" && parts.length === 4 && parts[3] === "episodes") {
        const season = requireNumber(url.searchParams.get("season") || 1, "season");
        const episodeNo = requireNumber(url.searchParams.get("episode"), "episode");
        anime.episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
        const removed = anime.episodes.filter(e => Number(e.season) === season && Number(e.episode) === episodeNo);
        if (!removed.length) return fail("Episode not found", 404);
        anime.episodes = anime.episodes.filter(e => !(Number(e.season) === season && Number(e.episode) === episodeNo));
        await writeCatalog(token, catalog, sha);
        for (const episode of removed) if (episode.githubAssetId) { try { await deleteAsset(token, episode.githubAssetId); } catch {} }
        return json({ ok: true, deleted: { animeId: id, season, episode: episodeNo } });
      }
    }
    return fail("Endpoint not found", 404);
  } catch (error) {
    return fail(error.message || "Internal error", error.status || 500);
  }
}
export default { fetch: handle };
