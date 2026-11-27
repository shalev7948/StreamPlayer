#!/usr/bin/env python3
"""Upload an episode to StreamPlayer's GitHub Releases storage."""
import argparse
import http.client
import json
import mimetypes
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request

def request_json(url, token, method="GET", payload=None):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", "Bearer " + token)
    req.add_header("Accept", "application/vnd.github+json")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError(f"HTTP {exc.code}: {detail}") from exc

def api_call(base, token, path, payload=None):
    return request_json(base.rstrip("/") + path, token, "POST" if payload is not None else "GET", payload)

def upload_file(upload_url, token, file_path, content_type):
    parsed = urllib.parse.urlsplit(upload_url)
    connection = http.client.HTTPSConnection(parsed.netloc, timeout=3600, context=ssl.create_default_context())
    target = urllib.parse.urlunsplit(("", "", parsed.path, parsed.query, ""))
    size = os.path.getsize(file_path)
    connection.putrequest("POST", target)
    connection.putheader("Authorization", "Bearer " + token)
    connection.putheader("Accept", "application/vnd.github+json")
    connection.putheader("Content-Type", content_type)
    connection.putheader("Content-Length", str(size))
    connection.endheaders()
    with open(file_path, "rb") as source:
        while True:
            chunk = source.read(8 * 1024 * 1024)
            if not chunk:
                break
            connection.send(chunk)
    response = connection.getresponse()
    raw = response.read()
    connection.close()
    if response.status != 201:
        raise RuntimeError(f"GitHub upload failed ({response.status}): {raw.decode('utf-8', 'replace')}")
    return json.loads(raw)

def main():
    parser = argparse.ArgumentParser(description="Upload one episode to StreamPlayer")
    parser.add_argument("--api", required=True, help="Deployed StreamPlayer API base URL")
    parser.add_argument("--token", default=os.getenv("STREAMPLAYER_GITHUB_TOKEN"))
    parser.add_argument("--anime", required=True, help="Existing anime ID")
    parser.add_argument("--file", required=True, help="Video file path")
    parser.add_argument("--season", type=int, default=1)
    parser.add_argument("--episode", type=int, required=True)
    parser.add_argument("--title", default="")
    args = parser.parse_args()
    if not args.token:
        parser.error("Set --token or STREAMPLAYER_GITHUB_TOKEN")
    file_path = os.path.abspath(args.file)
    file_name = os.path.basename(file_path)
    size = os.path.getsize(file_path)
    content_type = mimetypes.guess_type(file_name)[0] or "application/octet-stream"
    api = args.api.rstrip("/")
    anime_path = urllib.parse.quote(args.anime, safe="")
    title = args.title or f"Episode {args.episode}"
    start = api_call(api, args.token, f"/v1/anime/{anime_path}/uploads", {
        "fileName": file_name, "fileSize": size, "contentType": content_type,
        "season": args.season, "episode": args.episode, "title": title
    })
    if not start.get("ok"):
        raise RuntimeError(start)
    try:
        print(f"Uploading {file_name} ({size:,} bytes) directly to GitHub...")
        asset = upload_file(start["uploadUrl"], args.token, file_path, content_type)
        print(f"GitHub received asset: {asset.get('name')} ({asset.get('size')} bytes)")
        result = request_json(api + f"/v1/anime/{anime_path}/uploads/complete", args.token, "POST", {
            "releaseId": start["releaseId"], "uploadName": start["uploadName"],
            "fileSize": size, "fileName": file_name, "season": args.season,
            "episode": args.episode, "title": title
        })
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except Exception:
        try:
            request_json(api + f"/v1/anime/{anime_path}/uploads/abort", args.token, "POST", {
                "releaseId": start["releaseId"], "uploadName": start["uploadName"]
            })
        except Exception:
            pass
        raise

if __name__ == "__main__":
    main()
