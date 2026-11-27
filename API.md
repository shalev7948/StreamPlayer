# StreamPlayer Bot API

This API is designed for bots, scripts, automation and AI agents. It does not require the website or a browser UI. A client needs only an API key and an HTTP client.

## What it does

- Create and list anime series.
- Upload very large video files directly from a bot/script to Cloudflare R2 using multipart uploads.
- Resume/retry individual parts while the upload is in progress (the client retains the upload ID and completed part ETags).
- Register an already-hosted HTTPS video URL.
- Delete episodes and series, including R2 objects uploaded through this API.
- Serve uploaded videos with HTTP byte-range support for seeking in players.

The API does not proxy video bytes through the Worker. The Worker creates signed part URLs; the bot sends each file part directly to R2. A 1GB file is split into 32MiB parts by default.

## Required Cloudflare setup

1. Create an R2 bucket named `streamplayer-videos`.
2. In Cloudflare, create an R2 API token with Object Read & Write access to this bucket. Copy its Access Key ID and Secret Access Key.
3. Configure the bucket CORS policy using the included `r2-cors.json` (allow `PUT`, `GET`, `HEAD` and expose `ETag`). This is required when a browser uploads directly; ordinary bot/server clients do not enforce browser CORS.
4. Deploy `api-worker.js` as a Worker.
5. Attach an R2 bucket binding:
   - Variable name: `VIDEOS`
   - Bucket: `streamplayer-videos`
6. Add these Worker secrets/variables:
   - Secret `API_KEY`: a long random key used by your bots.
   - Secret `GITHUB_TOKEN`: fine-grained GitHub token for `shalev7948/StreamPlayer` with Contents: Read and write.
   - Secret `R2_ACCESS_KEY_ID`: R2 S3 Access Key ID.
   - Secret `R2_SECRET_ACCESS_KEY`: R2 S3 Secret Access Key.
   - Variable `R2_ACCOUNT_ID`: Cloudflare account ID.
   - Variable `R2_BUCKET`: `streamplayer-videos`.
7. Deploy the Worker and use its `workers.dev` URL as the API base URL.

`wrangler.toml` is included as a starting point. Configure secrets with `wrangler secret put NAME`; never commit secret values.

## Authentication

Every endpoint except `GET /v1/health) and media playback requires:

```http
Authorization: Bearer YOUR_API_KEY
```

Keep the API key in the bot's environment variables or secret manager. Do not put it in public website JavaScript.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/health` | Public health check |
| GET | `/v1/anime` | List series |
| POST | `/v1/anime` | Create series |
| POST | `/v1/anime/{id}/episodes` | Register an existing HTTPS video URL |
| POST | `/v1/anime/{id}/uploads` | Start multipart upload; returns signed R2 part URLs |
| POST | `/v1/anime/{id}/uploads/complete` | Complete upload and add episode to catalog |
| POST | `/v1/anime/{id}/uploads/abort` | Abort incomplete upload |
| DELETE | `/v1/anime/{id}/episodes?season=1&episode=1` | Delete episode and its R2 object |
| DELETE | `/v1/anime/{id}` | Delete series and its R2 episode objects |

## Upload flow

1. Call `POST /v1/anime/{id}/uploads` with `fileName`, `fileSize`, `contentType`, `season`, and `episode`.
2. The API returns `uploadId`, `key`, and an array of signed part URLs.
3. Split the local file into the returned part sizes. PUT each chunk to its matching URL. Save the `ETag` response header for every successful part.
4. Call `POST /v1/anime/{id}/uploads/complete` with the same `key`, `uploadId`, metadata, and `parts: [{partNumber, etag}]`.
5. The API completes the R2 multipart object and adds its playback URL to `data/catalog.json`.

Signed URLs expire after seven days. If they expire, request new signed URLs is not yet exposed; restart the upload for now. Keep the upload ID and ETags safe until completion. R2 multipart uploads should be aborted if abandoned.

## Example request: create a series

```bash
curl -X POST "$API/v1/anime" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"id":"naruto","title":"Naruto","description":"Ninja anime"}'
```

## Example clients

- `examples/upload_episode.py` — Python CLI uploader.
- `examples/upload_episode.mjs` — Node.js uploader.

## Storage and pricing

Cloudflare R2 is separate object storage. It has a limited free monthly allowance, not unlimited free storage. Large libraries may incur storage and operation charges. The API's maximum declared file size is 5TiB; practical limits depend on the R2 plan and account configuration.

## Catalog compatibility

Completed uploads are added to the existing `data/catalog.json` structure under `anime[].episodes[]`, with `url` and `storageKey` fields. The website and Stremio catalog builder can continue using the episode URL field.
