const OWNER = "shalev7948";
const REPO = "StreamPlayer";
const BRANCH = "main";
const CATALOG = "data/catalog.json";
const RELEASE_TAG = "streamplayer-videos";
const MAX_UPLOAD = 90 * 1024 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type,X-File-Name,X-Season,X-Episode,X-Episode-Title",
  "Access-Control-Max-Age": "86400"
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const err = (message, status = 400) => json({ ok: false, error: message }, status);

function isAuthorized(request, env) {
  const header = request.headers.get("Authorization") || "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return Boolean(env.API_KEY && supplied && supplied === env.API_KEY);
}

async function github(token, path, options = {}) {
  const response = await fetch("https://api.github.com" + path, {
    ...options,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || "GitHub API returned " + response.status);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function getCatalog(token) {
  const data = await github(token, `/repos/${OWNER}/${REPO}/contents/${CATALOG}?ref=${BRANCH}`);
  if (!data.content) throw new Error("GitHub returned an empty catalog file");
  const binary = atob(data.content.replace(/\\n/g, ""));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const catalog = JSON.parse(new TextDecoder().decode(bytes));
  if (!catalog || !Array.isArray(catalog.anime)) {
    throw new Error("Catalog format is invalid: expected an anime array");
  }
  return { catalog, sha: data.sha };
}

async function saveCatalog(token, catalog, sha) {
  const bytes = new TextEncoder().encode(JSON.stringify(catalog, null, 2));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return github(token, `/repos/${OWNER}/${REPO}/contents/${CATALOG}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Update catalog via StreamPlayer API",
      branch: BRANCH,
      sha,
      content: btoa(binary)
    })
  });
}

const slug = value => (value || "")
  .toLowerCase()
  .normalize("NFKD")
  .replace(/[^a-z0-9-]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 70);

function safeName(value) {
  return (value || "episode.bin")
    .replace(/[\\/\0]/g, "_")
    .replace(/[^\w.()\- א-ת]/g, "_")
    .slice(0, 180) || "episode.bin";
}

async function handler(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const url = new URL(request.url);
  const path = url.pathname.replace(/\\/+$/, "").split("/").filter(Boolean);
  if (path[0] !== "v1") return err("Unknown endpoint", 404);

  if (request.method === "GET" && path.length === 2 && path[1] === "health") {
    return json({ ok: true, service: "StreamPlayer API", version: "1.1" });
  }

  if (!env.API_KEY || !env.GITHUB_TOKEN) {
    return err("Worker is not configured. Set API_KEY and GITHUB_TOKEN secrets.", 503);
  }
  if (!isAuthorized(request, env)) return err("Invalid or missing API key.", 401);

  try {
    const token = env.GITHUB_TOKEN;
    await github(token, `/repos/${OWNER}/${REPO}`);
    const { catalog, sha } = await getCatalog(token);

    if (request.method === "GET" && path.length === 2 && path[1] === "anime") {
      return json({ ok: true, anime: catalog.anime });
    }

    if (request.method === "POST" && path.length === 2 && path[1] === "anime") {
      const body = await request.json();
      const title = String(body.title || "").trim();
      const id = slug(body.id || body.slug || title);
      if (!title || !id) return err("title and a valid id are required");
      if (catalog.anime.some(item => item.id === id)) return err("Anime id already exists", 409);

      const anime = {
        id,
        title,
        poster: String(body.poster || ""),
        description: String(body.description || ""),
        episodes: []
      };
      catalog.anime.push(anime);
      await saveCatalog(token, catalog, sha);
      return json({ ok: true, anime }, 201);
    }

    if (path.length >= 3 && path[1] === "anime") {
      const id = decodeURIComponent(path[2]);
      const anime = catalog.anime.find(item => item.id === id);
      if (!anime) return err("Anime not found", 404);

      if (request.method === "DELETE" && path.length === 3) {
        catalog.anime = catalog.anime.filter(item => item.id !== id);
        await saveCatalog(token, catalog, sha);
        return json({ ok: true, deleted: id, note: "Video assets in the GitHub Release were not deleted." });
      }

      if (request.method === "POST" && path.length === 4 && path[3] === "episodes") {
        let season = Math.max(1, Number(request.headers.get("X-Season") || 1));
        let episode = Math.max(1, Number(request.headers.get("X-Episode") || 1));
        let title = request.headers.get("X-Episode-Title") || ("Episode " + episode);
        let videoUrl = "";
        let fileName = "";

        if ((request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) {
          const body = await request.json();
          season = Math.max(1, Number(body.season || season));
          episode = Math.max(1, Number(body.episode || episode));
          title = String(body.title || title);
          videoUrl = String(body.url || "");
          fileName = String(body.fileName || "");
          if (!/^https:\/\//i.test(videoUrl)) return err("A valid HTTPS video url is required");
        } else {
          const sizeHeader = request.headers.get("Content-Length");
          if (sizeHeader && Number(sizeHeader) > MAX_UPLOAD) {
            return err("API upload limit is 90 MiB. Use the StreamPlayer desktop uploader for larger files.", 413);
          }
          if (!request.body) return err("Video file body is missing");
          fileName = safeName(decodeURIComponent(request.headers.get("X-File-Name") || "episode.bin"));
          const release = await github(token, `/repos/${OWNER}/${REPO}/releases/tags/${RELEASE_TAG}`);
          const uploadUrl = release.upload_url.replace(/\\{\\?.*$/, "") + "?name=" + encodeURIComponent(fileName);
          const uploadHeaders = {
            Authorization: "Bearer " + token,
            Accept: "application/vnd.github+json",
            "Content-Type": request.headers.get("Content-Type") || "application/octet-stream"
          };
          if (sizeHeader) uploadHeaders["Content-Length"] = sizeHeader;
          const uploadResponse = await fetch(uploadUrl, {
            method: "POST",
            headers: uploadHeaders,
            body: request.body
          });
          const asset = await uploadResponse.json().catch(() => ({}));
          if (!uploadResponse.ok) {
            throw new Error(asset.message || "GitHub Release upload failed: " + uploadResponse.status);
          }
          videoUrl = asset.browser_download_url;
        }

        if (!Number.isInteger(season) || season < 1 || !Number.isInteger(episode) || episode < 1) {
          return err("season and episode must be positive whole numbers");
        }
        anime.episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
        const item = { season, episode, title, url: videoUrl, fileName };
        const existing = anime.episodes.find(entry =>
          Number(entry.season) === season && Number(entry.episode) === episode
        );
        if (existing) Object.assign(existing, item);
        else anime.episodes.push(item);

        await saveCatalog(token, catalog, sha);
        return json({ ok: true, animeId: id, episode: item }, 201);
      }

      if (request.method === "DELETE" && path.length === 4 && path[3] === "episodes") {
        const season = Number(url.searchParams.get("season") || 1);
        const episodeNumber = Number(url.searchParams.get("episode"));
        if (!Number.isInteger(season) || season < 1 ||
            !Number.isInteger(episodeNumber) || episodeNumber < 1) {
          return err("Positive season and episode query parameters are required");
        }
        const before = anime.episodes.length;
        anime.episodes = anime.episodes.filter(entry =>
          !(Number(entry.season) === season && Number(entry.episode) === episodeNumber)
        );
        if (before === anime.episodes.length) return err("Episode not found", 404);
        await saveCatalog(token, catalog, sha);
        return json({
          ok: true,
          deleted: { animeId: id, season, episode: episodeNumber },
          note: "The video asset in the GitHub Release was not deleted."
        });
      }
    }

    return err("Endpoint not found", 404);
  } catch (error) {
    return err(error.message || "Internal error", error.status || 500);
  }
}

export default {
  fetch(request, env) {
    return handler(request, env);
  }
};
