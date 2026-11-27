#!/usr/bin/env node
// STREAMPLAYER_GITHUB_TOKEN=... node examples/upload_episode.mjs --api https://YOUR-WORKER.workers.dev --anime naruto --file ./episode.mp4 --episode 1
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { pipeline } from "node:stream/promises";

const args = Object.fromEntries(process.argv.slice(2).reduce((all, value, i, arr) => {
  if (value.startsWith("--")) all.push([value.slice(2), arr[i + 1]]);
  return all;
}, []));
const API = args.api;
const TOKEN = process.env.STREAMPLAYER_GITHUB_TOKEN;
if (!API || !TOKEN || !args.anime || !args.file || !args.episode) {
  console.error("Required: --api URL --anime ID --file PATH --episode NUMBER and STREAMPLAYER_GITHUB_TOKEN");
  process.exit(1);
}
const filePath = path.resolve(args.file);
const stat = fs.statSync(filePath);
const fileName = path.basename(filePath);
const season = Number(args.season || 1);
const episode = Number(args.episode);
const headers = { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" };

async function api(route, body) {
  const response = await fetch(API.replace(/\/$/, "") + route, {
    method: body === undefined ? "GET" : "POST",
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || response.statusText);
  return result;
}
function uploadDirect(uploadUrl, contentType) {
  return new Promise((resolve, reject) => {
    const req = https.request(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + TOKEN,
        Accept: "application/vnd.github+json",
        "Content-Type": contentType,
        "Content-Length": String(stat.size)
      }
    }, response => {
      let data = "";
      response.setEncoding("utf8");
      response.on("data", chunk => data += chunk);
      response.on("end", () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch { parsed = {}; }
        if (response.statusCode !== 201) return reject(new Error("GitHub upload failed (" + response.statusCode + "): " + data));
        resolve(parsed);
      });
    });
    req.on("error", reject);
    pipeline(fs.createReadStream(filePath), req).catch(reject);
  });
}
const animePath = encodeURIComponent(args.anime);
const contentType = fileName.toLowerCase().endsWith(".mp4") ? "video/mp4" : "application/octet-stream";
const title = args.title || "Episode " + episode;
const start = await api("/v1/anime/" + animePath + "/uploads", {
  fileName, fileSize: stat.size, contentType, season, episode, title
});
try {
  console.log("Uploading " + fileName + " (" + stat.size.toLocaleString() + " bytes) directly to GitHub...");
  const asset = await uploadDirect(start.uploadUrl, contentType);
  console.log("GitHub received:", asset.name, asset.size);
  const result = await api("/v1/anime/" + animePath + "/uploads/complete", {
    releaseId: start.releaseId, uploadName: start.uploadName,
    fileSize: stat.size, fileName, season, episode, title
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  try {
    await api("/v1/anime/" + animePath + "/uploads/abort", {
      releaseId: start.releaseId, uploadName: start.uploadName
    });
  } catch {}
  throw error;
}
