# StreamPlayer API

## Cloudflare Worker setup

Deploy `api-worker.js` as a Cloudflare Worker. In **Settings → Variables and Secrets**, add these two secrets:

- `API_KEY`: a long, random key that clients will send as `Authorization: Bearer <API_KEY>`.
- `GITHUB_TOKEN`: a GitHub fine-grained Personal Access Token for `shalev7948/StreamPlayer` with **Contents: Read and write** and access to Releases.

Do not put either secret in public website JavaScript or commit it to GitHub. The Worker URL shown by Cloudflare is the API base URL. The health check is public.

## Authentication

All endpoints except health require:

```http
Authorization: Bearer YOUR_API_KEY
```

## Endpoints

- `GET /v1/health` — health check (no authentication).
- `GET /v1/anime` — list all series.
- `POST /v1/anime` — create a series. JSON:
  ```json
  {"title":"Naruto","id":"naruto","poster":"https://example.com/poster.jpg","description":"Description"}
  ```
- `POST /v1/anime/{id}/episodes` — add or replace an episode.
  - Register an existing HTTPS video URL with JSON:
    ```json
    {"season":1,"episode":1,"title":"Episode 1","url":"https://example.com/video.mp4","fileName":"episode.mp4"}
    ```
  - Upload a video by sending the raw file as the request body, with headers `X-File-Name`, `X-Season`, `X-Episode`, and optional `X-Episode-Title`. The Worker endpoint is limited to 90 MiB. Use the StreamPlayer desktop uploader for larger files.
- `DELETE /v1/anime/{id}` — remove the series from the catalog. It does not delete video assets from the GitHub Release.
- `DELETE /v1/anime/{id}/episodes?season=1&episode=1` — remove an episode from the catalog. It does not delete the video asset from the GitHub Release.

Successful responses contain `ok: true`; errors contain `ok: false` and `error`.

## Example: create a series

```js
const API = "https://YOUR-WORKER.workers.dev";
const apiKey = "YOUR_API_KEY";

const response = await fetch(API + "/v1/anime", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + apiKey,
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    title: "Naruto",
    id: "naruto",
    description: "A ninja adventure"
  })
});
const result = await response.json();
```

**Important:** the API key is the value you set as the Cloudflare Worker secret `API_KEY`. The GitHub token is stored separately as `GITHUB_TOKEN` and is never sent by API clients.
