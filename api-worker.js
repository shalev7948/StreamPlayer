const OWNER = "shalev7948";
const REPO = "StreamPlayer";
const BRANCH = "main";
const CATALOG_PATH = "data/catalog.json";
const PART_SIZE = 32 * 1024 * 1024;
const MAX_PARTS = 10000;
const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,HEAD,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type,X-File-Name,X-Season,X-Episode,X-Episode-Title,Range",
  "Access-Control-Expose-Headers": "ETag,Content-Range,Accept-Ranges,Content-Length",
  "Access-Control-Max-Age": "86400"
};
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const fail = (message, status = 400) => json({ ok: false, error: message }, status);
const enc = value => encodeURIComponent(value).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
const utf8 = value => new TextEncoder().encode(value);

async function hmac(key, value) {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, utf8(value)));
}
async function sha256(value) { return hex(await crypto.subtle.digest("SHA-256", utf8(value))); }

async function presignPart(env, key, uploadId, partNumber) {
  const host = env.R2_ACCOUNT_ID + ".r2.cloudflarestorage.com";
  const region = "auto";
  const service = "s3";
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const scope = date + "/" + region + "/" + service + "/aws4_request";
  const credential = env.R2_ACCESS_KEY_ID + "/" + scope;
  const path = "/" + enc(env.R2_BUCKET) + "/" + key.split("/").map(enc).join("/");
  const params = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", credential],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", "604800"],
    ["X-Amz-SignedHeaders", "host"],
    ["partNumber", String(partNumber)],
    ["uploadId", uploadId]
  ].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => a[0].localeCompare(b[0]));
  const query = params.map(([k, v]) => k + "=" + v).join("&");
  const canonical = ["PUT", path, query, "host:" + host + "\n", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256(canonical)].join("\n");
  const kDate = await hmac(utf8("AWS4" + env.R2_SECRET_ACCESS_KEY), date);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, service);
  const kSigning = await hmac(kService, "aws4_request");
  const signature = hex(await hmac(kSigning, stringToSign));
  return "https://" + host + path + "?" + query + "&X-Amz-Signature=" + signature;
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
    const error = new Error(data.message || "GitHub API error " + response.status);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function readCatalog(token) {
  const data = await github(token, `/repos/${OWNER}/${REPO}/contents/${CATALOG_PATH}?ref=${BRANCH}`);
  const binary = atob((data.content || "").replace(/\\n/g, ""));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const catalog = JSON.parse(new TextDecoder().decode(bytes));
  if (!catalog || !Array.isArray(catalog.anime)) throw new Error("Catalog schema mismatch: expected catalog.anime array");
  return { catalog, sha: data.sha };
}
async function writeCatalog(token, catalog, sha) {
  const bytes = utf8(JSON.stringify(catalog, null, 2));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return github(token, `/repos/${OWNER}/${REPO}/contents/${CATALOG_PATH}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Update StreamPlayer catalog via API",
      branch: BRANCH,
      sha,
      content: btoa(binary)
    })
  });
}
const slug = value => String(value || "").toLowerCase().normalize("NFKD")
  .replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const safeFile = value => String(value || "episode.mp4")
  .replace(/[\\/\0]/g, "_").replace(/[^\w.()\- א-ת]/g, "_").slice(0, 150) || "episode.mp4";
const requireNumber = (value, name) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(name + " must be a positive whole number");
  return n;
};

async function media(request, env, key) {
  if (!key || key.includes("..")) return fail("Invalid media path", 400);
  const object = request.method === "HEAD"
    ? await env.VIDEOS.head(key)
    : await env.VIDEOS.get(key, request.headers.get("Range") ? { range: request.headers } : {});
  if (!object) return fail("Media not found", 404);
  const headers = new Headers(CORS);
  object.writeHttpMetadata(headers);
  headers.set("Accept-Ranges", "bytes");
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  let status = 200;
  if (object.range) {
    const start = object.range.offset;
    const end = start + object.range.length - 1;
    headers.set("Content-Range", `bytes ${start}-${end}/${object.size}`);
    headers.set("Content-Length", String(object.range.length));
    status = 206;
  } else {
    headers.set("Content-Length", String(object.size));
  }
  return new Response(request.method === "HEAD" ? null : object.body, { status, headers });
}

async function handle(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
  const url = new URL(request.url);
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);

  if (parts[0] === "media" && (request.method === "GET" || request.method === "HEAD")) {
    return media(request, env, parts.slice(1).map(decodeURIComponent).join("/"));
  }
  if (parts[0] !== "v1") return fail("Unknown endpoint", 404);
  if (request.method === "GET" && parts.length === 2 && parts[1] === "health") {
    return json({ ok: true, service: "StreamPlayer Bot API", version: "2.0", uploadMode: "R2 multipart" });
  }

  const supplied = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!env.API_KEY || supplied !== env.API_KEY) return fail("Invalid or missing API key", 401);
  if (!env.GITHUB_TOKEN || !env.VIDEOS || !env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID ||
      !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) {
    return fail("Worker configuration is incomplete. Check GitHub and R2 secrets/binding.", 503);
  }

  try {
    const token = env.GITHUB_TOKEN;
    const { catalog, sha } = await readCatalog(token);

    if (request.method === "GET" && parts.length === 2 && parts[1] === "anime") {
      return json({ ok: true, anime: catalog.anime });
    }

    if (request.method === "POST" && parts.length === 2 && parts[1] === "anime") {
      const body = await request.json();
      const title = String(body.title || "").trim();
      const id = slug(body.id || body.slug || title);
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
        for (const episode of (anime.episodes || [])) {
          if (episode.storageKey) await env.VIDEOS.delete(episode.storageKey);
        }
        catalog.anime = catalog.anime.filter(item => item.id !== id);
        await writeCatalog(token, catalog, sha);
        return json({ ok: true, deleted: id });
      }

      if (request.method === "POST" && parts.length === 4 && parts[3] === "episodes") {
        const body = await request.json();
        const season = requireNumber(body.season || 1, "season");
        const episodeNo = requireNumber(body.episode, "episode");
        const videoUrl = String(body.url || "");
        if (!/^https:\/\//i.test(videoUrl)) return fail("A valid HTTPS video URL is required");
        anime.episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
        const item = {
          season, episode: episodeNo, title: String(body.title || ("Episode " + episodeNo)),
          url: videoUrl, fileName: String(body.fileName || "")
        };
        const old = anime.episodes.find(e => Number(e.season) === season && Number(e.episode) === episodeNo);
        if (old) Object.assign(old, item); else anime.episodes.push(item);
        await writeCatalog(token, catalog, sha);
        return json({ ok: true, animeId: id, episode: item }, 201);
      }

      if (request.method === "POST" && parts.length === 4 && parts[3] === "uploads") {
        const body = await request.json();
        const fileSize = requireNumber(body.fileSize, "fileSize");
        if (fileSize > MAX_FILE_SIZE) return fail("Maximum supported object size is 5 TiB");
        const season = requireNumber(body.season || 1, "season");
        const episodeNo = requireNumber(body.episode, "episode");
        const filename = safeFile(body.fileName || body.filename);
        const partSize = Math.max(PART_SIZE, Math.ceil(fileSize / MAX_PARTS / PART_SIZE) * PART_SIZE);
        const totalParts = Math.ceil(fileSize / partSize);
        if (totalParts > MAX_PARTS) return fail("File requires too many upload parts");
        const key = `anime/${id}/s${season}-e${episodeNo}-${crypto.randomUUID()}-${filename}`;
        const upload = await env.VIDEOS.createMultipartUpload(key, {
          httpMetadata: { contentType: String(body.contentType || "video/mp4") }
        });
        const signedParts = [];
        for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
          signedParts.push({
            partNumber,
            url: await presignPart(env, key, upload.uploadId, partNumber),
            size: Math.min(partSize, fileSize - (partNumber - 1) * partSize)
          });
        }
        return json({
          ok: true, animeId: id, key, uploadId: upload.uploadId,
          partSize, totalParts, expiresIn: 3600, parts: signedParts
        }, 201);
      }

      if (request.method === "POST" && parts.length === 5 && parts[3] === "uploads" && parts[4] === "complete") {
        const body = await request.json();
        const key = String(body.key || "");
        const uploadId = String(body.uploadId || "");
        if (!key.startsWith(`anime/${id}/`) || !uploadId) return fail("Invalid key or uploadId");
        if (!Array.isArray(body.parts) || !body.parts.length) return fail("parts array is required");
        const completedParts = body.parts.map(p => ({
          partNumber: requireNumber(p.partNumber, "partNumber"),
          etag: String(p.etag || "").replace(/^"|"$/g, "")
        }));
        if (completedParts.some(p => !p.etag)) return fail("Every part must include the ETag returned by R2");
        const multipart = env.VIDEOS.resumeMultipartUpload(key, uploadId);
        const object = await multipart.complete(completedParts);
        const season = requireNumber(body.season || 1, "season");
        const episodeNo = requireNumber(body.episode, "episode");
        const filename = safeFile(body.fileName || body.filename);
        const base = url.origin;
        const item = {
          season, episode: episodeNo, title: String(body.title || ("Episode " + episodeNo)),
          url: base + "/media/" + key.split("/").map(enc).join("/"),
          fileName: filename, storageKey: key
        };
        anime.episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
        const old = anime.episodes.find(e => Number(e.season) === season && Number(e.episode) === episodeNo);
        if (old?.storageKey && old.storageKey !== key) await env.VIDEOS.delete(old.storageKey);
        if (old) Object.assign(old, item); else anime.episodes.push(item);
        await writeCatalog(token, catalog, sha);
        return json({ ok: true, animeId: id, episode: item, size: object.size }, 201);
      }

      if (request.method === "POST" && parts.length === 5 && parts[3] === "uploads" && parts[4] === "abort") {
        const body = await request.json();
        const key = String(body.key || "");
        const uploadId = String(body.uploadId || "");
        if (!key.startsWith(`anime/${id}/`) || !uploadId) return fail("Invalid key or uploadId");
        await env.VIDEOS.resumeMultipartUpload(key, uploadId).abort();
        return json({ ok: true, aborted: true });
      }

      if (request.method === "DELETE" && parts.length === 4 && parts[3] === "episodes") {
        const season = requireNumber(url.searchParams.get("season") || 1, "season");
        const episodeNo = requireNumber(url.searchParams.get("episode"), "episode");
        const before = anime.episodes.length;
        const removed = anime.episodes.filter(e => Number(e.season) === season && Number(e.episode) === episodeNo);
        if (!removed.length) return fail("Episode not found", 404);
        for (const episode of removed) if (episode.storageKey) await env.VIDEOS.delete(episode.storageKey);
        anime.episodes = anime.episodes.filter(e => !(Number(e.season) === season && Number(e.episode) === episodeNo));
        await writeCatalog(token, catalog, sha);
        return json({ ok: true, deleted: { animeId: id, season, episode: episodeNo } });
      }
    }
    return fail("Endpoint not found", 404);
  } catch (error) {
    return fail(error.message || "Internal error", error.status || 500);
  }
}

export default { fetch: handle };
