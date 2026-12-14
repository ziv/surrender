#!/usr/bin/env python3
"""Static file server for the viewer that tells the browser not to cache anything.

The plain `python3 -m http.server` sends no cache headers, so browsers keep serving
old copies of the modules and site files for a while after they change.

Usage: python3 tools/serve.py [port]
"""
import http.server
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler) as httpd:
        print("serving %s at http://localhost:%d" % (ROOT, port))
        httpd.serve_forever()
