#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ذراع الروبوت — سيرفر محلي بسيط
لا يحتاج أي مكتبات خارجية. شغّله وافتح المتصفح.
"""

import http.server
import os
import socket
import sys
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PORT = 8000

BANNER = """
\033[96m
  ┌──────────────────────────────────────────────┐
  │   ذراع الروبوت — تحكم باليد                  │
  │   3D Robot Arm · Hand Control                │
  └──────────────────────────────────────────────┘
\033[0m"""


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "--verbose" in sys.argv:
            super().log_message(fmt, *args)


def free_port(start):
    port = start
    while port < start + 40:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind(("127.0.0.1", port))
            s.close()
            return port
        except OSError:
            port += 1
        finally:
            try:
                s.close()
            except OSError:
                pass
    return start


def main():
    port = DEFAULT_PORT
    for i, a in enumerate(sys.argv):
        if a == "--port" and i + 1 < len(sys.argv):
            port = int(sys.argv[i + 1])
    port = free_port(port)
    url = "http://localhost:%d/" % port

    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    httpd.daemon_threads = True

    print(BANNER)
    print("  العنوان: \033[1;92m%s\033[0m" % url)
    print("  للإيقاف: Ctrl + C\n")
    sys.stdout.flush()

    def _open():
        try:
            webbrowser.open(url)
        except Exception:
            pass

    threading.Timer(0.9, _open).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  تم الإيقاف. إلى اللقاء 👋")
        httpd.shutdown()


if __name__ == "__main__":
    main()
