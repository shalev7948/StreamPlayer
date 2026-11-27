# StreamPlayer API

Base URL: `https://YOUR-WORKER.workers.dev`

Authenticate with the GitHub Personal Access Token that has **Contents: Read and write** access to `shalev7948/StreamPlayer`:

```http
Authorization: Bearer YOUR_GITHUB_TOKEN
```

The token is the API key. Never publish it in website JavaScript, source control, or a shared URL.

## Endpoints

- `GET /v1/health` — health check (no authentication).
- `GET /v1/anime` — list series.
- `POST /v1/anime` — create a series. JSON: `{"title":"Naruto","id":"naruto","poster":"https://…","description":"…"}`.
- `POST /v1/anime/{id}/episodes` — upload or register an episode.
  - Register an existing HTTPS video: JSON `{"season":1,"episode":1,"title":"Episode 1","url":"https://…","fileName":"episode.mp4"}`.
  - Upload a file: raw video as request body, with `X-File-Name`, `X-Season`, `X-Episode`, and optional `X-Episode-Title` headers.
  - Worker upload limit: 90 MiB. Larger files use the StreamPlayer desktop uploader, which sends directly to GitHub Releases.
- `DELETE /v1/anime/{id}` — remove a series from the catalog (stored video assets are not deleted).
- `DELETE /v1/anime/{id}/episodes?season={season}&episode={number}` — remove an episode from the catalog (stored video asset is not deleted).

Successful responses contain `ok: true`; errors contain `ok: false` and `error`.

## Example

```js
const API = "https://YOUR-WORKER.workers.dev";
const headers = { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" };
const result = await fetch(API + "/v1/anime", {
  method: "POST", headers,
  body: JSON.stringify({ title: "Naruto", id: "naruto" })
}).then(r => r.json());
```

Deploy `api-worker.js` as a Cloudflare Worker. Its workers.dev URL is the API base URL. The API key is the GitHub token supplied per request; no token is hard-coded in the Worker.
