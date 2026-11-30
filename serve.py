# Servidor local sin caché: el navegador siempre recibe la última versión de los archivos.
# Uso: python3 serve.py  (y abrir http://localhost:8123)
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8123


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


ROOT = os.path.dirname(os.path.abspath(__file__))
http.server.ThreadingHTTPServer(("", PORT), functools.partial(NoCache, directory=ROOT)).serve_forever()
