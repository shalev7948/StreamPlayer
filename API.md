# StreamPlayer Bot API

REST API for bots, scripts, automation and AI agents. No website or browser UI is required.

## Storage model

Videos are stored as assets in the existing GitHub Release:

- Repository: shalev7948/StreamPlayer
- Release tag: streamplayer-videos
- Catalog: data/catalog.json

The API does **not** receive or proxy video bytes. It prepares a unique GitHub Release upload URL, then the bot sends the file directly from its machine to GitHub. This avoids Worker/Render/Vercel request-body limits and avoids R2 or any other external storage.

Each client uses a GitHub token with **Contents: Read and write** permission for shalev7948/StreamPlayer. The same token is used for API calls and the direct GitHub asset upload. Keep it in an environment variable or secret manager; never put it in website JavaScript, publish it, or commit it to the repository.

## Deploy

1. Deploy api-worker.js as a Cloudflare Worker (the Worker is only a small API control plane; it does not store video files).
2. No R2 bucket, R2 credentials, API_KEY, or GITHUB_TOKEN Worker secret is needed.
3. Use the Worker URL as the API base URL.
4. Create a fine-grained GitHub token limited to shalev7948/StreamPlayer with Contents: Read and write.

wrangler.toml is included. Deploy with the Cloudflare dashboard or Wrangler CLI. Do not add token values to wrangler.toml.

## Authentication

Send the GitHub token on every protected API request:

~~~http
Authorization: Bearer YOUR_GITHUB_TOKEN
Content-Type: application/json
~~~

The token is not stored by the Worker. The upload URL returned by the API is not a replacement for authentication: the direct upload request must also include the same GitHub token.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | /v1/health | Public health check |
| GET | /v1/anime | List all series |
| POST | /v1/anime | Create a series |
| POST | /v1/anime/{id}/episodes | Register an existing HTTPS video URL |
| POST | /v1/anime/{id}/uploads | Prepare a direct GitHub Release asset upload |
| POST | /v1/anime/{id}/uploads/complete | Verify uploaded asset and add episode to catalog |
| POST | /v1/anime/{id}/uploads/abort | Delete an uploaded-but-unregistered asset |
| DELETE | /v1/anime/{id}/episodes?season=1&episode=1 | Delete an episode and its GitHub asset |
| DELETE | /v1/anime/{id} | Delete a series and its GitHub assets |

## Upload flow

1. Call POST /v1/anime/{id}/uploads with JSON:
   {"fileName":"episode.mp4","fileSize":1073741824,"contentType":"video/mp4","season":1,"episode":1,"title":"Episode 1"}.
2. The API returns uploadUrl, uploadName, and releaseId.
3. Send the raw file bytes directly to uploadUrl using **POST**, with Authorization: Bearer YOUR_GITHUB_TOKEN, Content-Type: video/mp4 (or the actual media type), and an accurate Content-Length. Do not wrap the bytes in JSON or multipart form data.
4. Call POST /v1/anime/{id}/uploads/complete with releaseId, uploadName, fileSize, fileName, season, episode, and optional title.
5. The API checks that GitHub has fully received the asset, then updates data/catalog.json. The website and Stremio catalog builder use the resulting url field as before.

If the upload fails after GitHub creates an incomplete asset, call the abort endpoint. The Python and Node examples perform this cleanup automatically.

## Examples

Python (streams the file from disk in 8 MiB chunks):

~~~powershell
$env:STREAMPLAYER_GITHUB_TOKEN="YOUR_TOKEN"
python examples/upload_episode.py --api "https://streamplayer-api.vercel.app" --anime "naruto" --file "D:\Videos\episode.mp4" --season 1 --episode 1
~~~

Node.js:

~~~powershell
$env:STREAMPLAYER_GITHUB_TOKEN="YOUR_TOKEN"
node examples/upload_episode.mjs --api "https://streamplayer-api.vercel.app" --anime "naruto" --file "D:\Videos\episode.mp4" --season 1 --episode 1
~~~

- examples/upload_episode.py — Python CLI uploader.
- examples/upload_episode.mjs — Node.js CLI uploader.
- openapi.yaml — OpenAPI 3.1 API description.

## GitHub storage limits

This setup uses GitHub Releases, not unlimited storage. GitHub applies repository and release-asset limits and may restrict unusually large or excessive use. The upload endpoint requires a raw binary HTTP request and an authenticated client. Check GitHub's current limits before building a very large library. A video around 1 GB is sent directly from the client and does not pass through the Worker.

## Compatibility

Completed uploads are stored in the existing data/catalog.json schema:

~~~json
{
  "season": 1,
  "episode": 1,
  "title": "Episode 1",
  "url": "https://github.com/shalev7948/StreamPlayer/releases/download/streamplayer-videos/asset.mp4",
  "fileName": "episode.mp4",
  "githubAssetId": 123456,
  "githubReleaseId": 123456
}
~~~

The additional GitHub IDs allow the API to remove the corresponding release asset when an episode or series is deleted. Existing catalog entries continue to work unchanged.
