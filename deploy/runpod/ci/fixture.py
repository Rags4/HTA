"""Minimal local Ollama CLI and HTTP fixture. Mounted only during CI."""
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def send_data(self, value):
        data = json.dumps(value).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/tags":
            self.send_data({"models": [{"model": tag, "name": tag}
                                       for tag in ("bge-m3:latest", "qwen3:8b")]})
        else:
            self.send_error(404)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/api/embed" and body["model"] == "bge-m3":
            self.send_data({"model": "bge-m3", "embeddings": [[1.0] + [0.0] * 1023]})
        else:
            self.send_error(404)


if __name__ == "__main__":
    if sys.argv[1] == "serve":
        HTTPServer(("127.0.0.1", 11434), Handler).serve_forever()
    elif sys.argv[1] != "show":
        raise SystemExit("Unexpected CLI call")
