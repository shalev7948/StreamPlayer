#!/usr/bin/env python3
"""Upload a large episode to StreamPlayer using multipart R2 URLs."""
import argparse
import json
import math
import os
import sys
import urllib.request
import urllib.error

def api(base, key, path, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(base.rstrip("/") + path, data=data, method="GET" if payload is None else "POST")
    req.add_header("Authorization", "Bearer " + key)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req) as response:
        return json.loads(response.read())

def put_part(url, chunk):
    req = urllib.request.Request(url, data=chunk, method="PUT")
    req.add_header("Content-Type", "application/octet-stream")
    with urllib.request.urlopen(req) as response:
        etag = response.headers.get("ETag")
        if not etag:
            raise RuntimeError("R2 did not return an ETag. Check R2 CORS expose headers if running in a browser.")
        return etag.strip('"')

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", required=True, help="Worker URL, e.g. https://your-api.workers.dev")
    parser.add_argument("--key", default=os.getenv("STREAMPLAYER_API_KEY"))
    parser.add_argument("--anime", required=True, help="Anime ID")
    parser.add_argument("--file", required=True)
    parser.add_argument("--season", type=int, default=1)
    parser.add_argument("--episode", type=int, required=True)
    parser.add_argument("--title", default="")
    args = parser.parse_args()
    if not args.key:
        parser.error("Set --key or STREAMPLAYER_API_KEY")

    size = os.path.getsize(args.file)
    filename = os.path.basename(args.file)
    content_type = "video/mp4" if filename.lower().endswith(".mp4") else "application/octet-stream"
    start = api(args.api, args.key, f"/v1/anime/{args.anime}/uploads", {
        "fileName": filename, "fileSize": size, "contentType": content_type,
        "season": args.season, "episode": args.episode, "title": args.title or f"Episode {args.episode}"
    })
    if not start.get("ok"):
        raise RuntimeError(start)

    parts_done = []
    part_size = start["partSize"]
    try:
        with open(args.file, "rb") as source:
            for part in start["parts"]:
                chunk = source.read(part["size"])
                etag = put_part(part["url"], chunk)
                parts_done.append({"partNumber": part["partNumber"], "etag": etag})
                print(f"Uploaded part {part['partNumber']}/{start['totalParts']}", flush=True)

        result = api(args.api, args.key, f"/v1/anime/{args.anime}/uploads/complete", {
            "key": start["key"], "uploadId": start["uploadId"], "parts": parts_done,
            "fileName": filename, "season": args.season, "episode": args.episode,
            "title": args.title or f"Episode {args.episode}"
        })
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except Exception:
        try:
            api(args.api, args.key, f"/v1/anime/{args.anime}/uploads/abort", {
                "key": start["key"], "uploadId": start["uploadId"]
            })
        except Exception:
            pass
        raise

if __name__ == "__main__":
    main()
