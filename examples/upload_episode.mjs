#!/usr/bin/env node
// Usage: STREAMPLAYER_API_KEY=... node examples/upload_episode.mjs --api https://... --anime naruto --file ./episode.mp4 --episode 1
import fs from "node:fs";
import path from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((all, value, i, arr) => {
  if (value.startsWith("--")) all.push([value.slice(2), arr[i + 1]]);
  return all;
}, []));
const API = args.api;
const KEY = process.env.STREAMPLAYER_API_KEY;
if (!API || !KEY || !args.anime || !args.file || !args.episode) {
  console.error("Required: --api URL --anime ID --file PATH --episode NUMBER and STREAMPLAYER_API_KEY");
  process.exit(1);
}
const filePath = path.resolve(args.file);
const stat = fs.statSync(filePath);
const fileName = path.basename(filePath);
const season = Number(args.season || 1);
const episode = Number(args.episode);
const headers = { Authorization: "Bearer " + KEY, "Content-Type": "application/json" };
async function api(route, body) {
  const response = await fetch(API.replace(/\/$/, "") + route, {
    method: "POST", headers, body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || response.statusText);
  return result;
}
const start = await api(`/v1/anime/${args.anime}/uploads`, {
  fileName, fileSize: stat.size,
  contentType: fileName.toLowerCase().endsWith(".mp4") ? "video/mp4" : "application/octet-stream",
  season, episode, title: args.title || `Episode ${episode}`
});
const completed = [];
try {
  const handle = await fs.promises.open(filePath, "r");
  try {
    for (const part of start.parts) {
      const buffer = Buffer.alloc(part.size);
      const { bytesRead } = await handle.read(buffer, 0, part.size, (part.partNumber - 1) * start.partSize);
      const response = await fetch(part.url, {
        method: "PUT", headers: { "Content-Type": "application/octet-stream" },
        body: buffer.subarray(0, bytesRead)
      });
      if (!response.ok) throw new Error("Part " + part.partNumber + " failed: " + response.status);
      const etag = response.headers.get("etag");
      if (!etag) throw new Error("Missing ETag for part " + part.partNumber);
      completed.push({ partNumber: part.partNumber, etag: etag.replace(/^"|"$/g, "") });
      console.log(`Uploaded ${part.partNumber}/${start.totalParts}`);
    }
  } finally {
    await handle.close();
  }
  const result = await api(`/v1/anime/${args.anime}/uploads/complete`, {
    key: start.key, uploadId: start.uploadId, parts: completed,
    fileName, season, episode, title: args.title || `Episode ${episode}`
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  try { await api(`/v1/anime/${args.anime}/uploads/abort`, { key: start.key, uploadId: start.uploadId }); } catch {}
  throw error;
}
