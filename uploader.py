import http.server
import http.client
import json
import os
import tempfile
import threading
import time
import urllib.parse
import webbrowser
import tkinter as tk
from tkinter import messagebox

OWNER = "shalev7948"
REPO = "StreamPlayer"
PORT = 8765
ALLOWED_ORIGIN = "https://shalev7948.github.io"
MAX_FILE = 2 * 1024 * 1024 * 1024 - 1

class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def cors(self):
        origin = self.headers.get("Origin", "")
        if origin == ALLOWED_ORIGIN:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def send_json(self, code, payload):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        if self.headers.get("Origin") != ALLOWED_ORIGIN:
            self.send_error(403)
            return
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-GitHub-Token, X-Release-Id, X-File-Name")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if self.path != "/health":
            self.send_error(404)
            return
        self.send_json(200, {"ok": True, "service": "StreamPlayer local uploader"})

    def do_POST(self):
        if self.path != "/upload":
            self.send_error(404)
            return
        if self.headers.get("Origin") != ALLOWED_ORIGIN:
            self.send_error(403, "Origin not allowed")
            return
        token = self.headers.get("X-GitHub-Token", "").strip()
        release_id = self.headers.get("X-Release-Id", "").strip()
        filename = urllib.parse.unquote(self.headers.get("X-File-Name", "episode.bin"))
        content_type = self.headers.get("Content-Type", "application/octet-stream")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"message": "Invalid Content-Length"})
            return
        if not token or not release_id.isdigit():
            self.send_json(400, {"message": "Missing GitHub token or release ID"})
            return
        if length <= 0 or length >= 2 * 1024 * 1024 * 1024:
            self.send_json(400, {"message": "File must be larger than zero and smaller than 2 GiB"})
            return

        temp_path = None
        try:
            fd, temp_path = tempfile.mkstemp(prefix="streamplayer-", suffix=".upload")
            received = 0
            with os.fdopen(fd, "wb") as out:
                while received < length:
                    chunk = self.rfile.read(min(1024 * 1024, length - received))
                    if not chunk:
                        raise ConnectionError("Browser connection ended before upload completed")
                    out.write(chunk)
                    received += len(chunk)

            safe_name = os.path.basename(filename).replace("\r", "").replace("\n", "") or "episode.bin"

            def send_asset(asset_name):
                query = urllib.parse.urlencode({"name": asset_name})
                path = f"/repos/{OWNER}/{REPO}/releases/{release_id}/assets?{query}"
                conn = http.client.HTTPSConnection("uploads.github.com", timeout=3600)
                conn.putrequest("POST", path)
                conn.putheader("Authorization", "Bearer " + token)
                conn.putheader("Accept", "application/vnd.github+json")
                conn.putheader("X-GitHub-Api-Version", "2022-11-28")
                conn.putheader("Content-Type", content_type)
                conn.putheader("Content-Length", str(length))
                conn.endheaders()
                with open(temp_path, "rb") as src:
                    while True:
                        chunk = src.read(1024 * 1024)
                        if not chunk:
                            break
                        conn.send(chunk)
                response = conn.getresponse()
                body = response.read()
                conn.close()
                try:
                    result = json.loads(body.decode("utf-8"))
                except Exception:
                    result = {"message": body.decode("utf-8", "replace")[:1000]}
                return response.status, result

            status, result = send_asset(safe_name)
            errors = result.get("errors", []) if isinstance(result, dict) else []
            duplicate_name = any(
                isinstance(item, dict) and item.get("code") == "already_exists"
                for item in errors
            )
            if status == 422 and duplicate_name:
                stem, ext = os.path.splitext(safe_name)
                retry_name = f"{stem}-{int(time.time())}-{time.time_ns() % 1000000:06d}{ext}"
                status, result = send_asset(retry_name)
                if isinstance(result, dict) and status in (200, 201):
                    result["original_filename"] = safe_name
                    result["stored_filename"] = retry_name

            if status not in (200, 201):
                self.send_json(status, result)
                return
            self.send_json(200, result)
        except Exception as exc:
            try:
                self.send_json(500, {"message": str(exc)})
            except Exception:
                pass
        finally:
            if temp_path and os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except OSError:
                    pass

    def log_message(self, fmt, *args):
        return

def main():
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        root = tk.Tk()
        root.withdraw()
        messagebox.showerror("StreamPlayer", "לא ניתן להפעיל את שירות ההעלאה. ייתכן שהוא כבר פועל או שהפורט 8765 תפוס.")
        return

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    root = tk.Tk()
    root.title("StreamPlayer Uploader")
    root.geometry("390x190")
    root.resizable(False, False)
    tk.Label(root, text="StreamPlayer Uploader", font=("Segoe UI", 15, "bold")).pack(pady=(18, 5))
    tk.Label(root, text="שירות ההעלאה פעיל במחשב שלך.", font=("Segoe UI", 10)).pack()
    tk.Label(root, text="השאר את החלון פתוח בזמן העלאת הפרקים.", font=("Segoe UI", 9)).pack(pady=4)
    tk.Button(root, text="פתח את אתר הניהול", command=lambda: webbrowser.open("https://shalev7948.github.io/StreamPlayer/admin.html")).pack(pady=12)
    tk.Label(root, text="סגירת החלון תעצור את שירות ההעלאה.", fg="#666").pack()
    def close():
        server.shutdown()
        server.server_close()
        root.destroy()
    root.protocol("WM_DELETE_WINDOW", close)
    root.mainloop()

if __name__ == "__main__":
    main()
