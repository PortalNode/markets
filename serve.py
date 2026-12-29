"""Serve only the compiled website on loopback."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from pathlib import Path
from urllib.request import urlopen
import errno
import webbrowser

directory = Path(__file__).resolve().parent / "site"
address = ("127.0.0.1", 8814)
url = "http://%s:%s/" % address
handler = partial(SimpleHTTPRequestHandler, directory=str(directory))
try:
    server = ThreadingHTTPServer(address, handler)
except OSError as exc:
    if exc.errno != errno.EADDRINUSE:
        raise
    with urlopen(url + "markets.js", timeout=2) as response:
        if response.read(65536) != (directory / "markets.js").read_bytes():
            raise SystemExit("Port 8814 is already in use by another app.")
    webbrowser.open(url)
else:
    print(url)
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
