# StreamPlayer API

The API is implemented as Vercel serverless functions. It is not live until this repository is deployed to a Vercel project.

## Environment variables
Set these in Vercel → Project → Settings → Environment Variables:

- `GITHUB_TOKEN`: GitHub fine-grained token for `shalev7948/StreamPlayer`, with Contents read/write permission.
- `ADMIN_API_KEY`: a long random secret used by the private management endpoints. Do not put the GitHub token in the browser.

## Endpoints

### Public catalog
`GET /api/catalog`

Returns the public anime catalog.

### Private catalog management
All requests below use `Authorization: Bearer <ADMIN_API_KEY>` and JSON bodies.

- `POST /api/catalog` with `{"action":"createAnime","anime":{"id":"naruto","title":"Naruto","poster":"https://...","description":"..."}}`
- `POST /api/catalog` with `{"action":"updateAnime","id":"naruto","patch":{"title":"Naruto"}}`
- `POST /api/catalog` with `{"action":"deleteAnime","id":"naruto"}`
- `POST /api/catalog` with `{"action":"addEpisode","id":"naruto","episode":{"season":1,"episode":1,"title":"Episode 1","url":"https://...","fileName":"episode.mp4"}}`
- `POST /api/catalog` with `{"action":"deleteEpisode","id":"naruto","season":1,"episode":1}`

The episode endpoint registers an uploaded video URL in the catalog. Large video files continue to upload through the StreamPlayer desktop uploader directly to GitHub Releases: serverless functions have request-body limits and should not proxy multi-gigabyte files. The desktop uploader returns the final release URL, which is then registered through `addEpisode`.

## Stremio
The active static addon remains hosted in the GitHub repository at `/stremio/manifest.json`. The legacy Vercel Stremio route uses the same `sp_` identifiers as the static addon.
