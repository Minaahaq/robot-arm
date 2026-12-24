#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Robot Arm — local static file server.
No third-party libraries: standard library only. Run it and open the browser.

Run with:  python3 app.py
"""

import sys

# This guard runs before any Python 3 module is imported, so an accidental
# "python app.py" (Python 2.7 on macOS) prints a clear message instead of
# "ImportError: No module named http.server".
if sys.version_info < (3, 7):
    sys.stderr.write("\n")
    sys.stderr.write("  This program needs Python 3. You are running Python %s.\n" % sys.version.split()[0])
    sys.stderr.write("  Start it with:   python3 app.py\n")
    sys.stderr.write("  Check it with:   python3 --version\n\n")
    sys.exit(1)

import http.server
import os
import socket
import subprocess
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
    return None


def main():
    port = DEFAULT_PORT
    for i, a in enumerate(sys.argv):
        if a == "--port" and i + 1 < len(sys.argv):
            raw = sys.argv[i + 1]
            try:
                port = int(raw)
                if port < 1024 or port > 65535:
                    print("  البورت لازم يكون بين 1024 و 65535 — هستخدم 8000.")
                    port = DEFAULT_PORT
            except ValueError:
                print("  قيمة البورت مش رقم: %r — هستخدم 8000." % raw)
                port = DEFAULT_PORT
    found = free_port(port)
    if found is None:
        print("  كل البورتات من %d لـ %d مشغولة." % (port, port + 39))
        print("  اقفل البرنامج اللي واخد البورت أو شغّل: python app.py --port 9000")
        sys.exit(1)
    port = found
    url = "http://localhost:%d/" % port

    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    httpd.daemon_threads = True

    print(BANNER)
    print("  العنوان: \033[1;92m%s\033[0m" % url)
    print("  للإيقاف: Ctrl + C\n")
    sys.stdout.flush()

    def _open():
        # على ماك: كروم بالتحديد، لأن سفاري مش بيدعم التعرف على الكلام
        if sys.platform == "darwin":
            for app in ("Google Chrome", "Microsoft Edge", "Chromium"):
                try:
                    if subprocess.call(["open", "-a", app, url], stderr=subprocess.DEVNULL) == 0:
                        return
                except Exception:
                    pass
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
