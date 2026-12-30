#!/usr/bin/env python3
"""Deploy KALDR to PythonAnywhere through its HTTP API (no SSH needed).

Environment:
  PA_TOKEN     PythonAnywhere API token            (required)
  PA_USERNAME  PythonAnywhere username, or a comma-separated list of candidates
               (the first one the token works for is used)
  PA_HOST      www.pythonanywhere.com | eu.pythonanywhere.com   (default www)
  PA_DOMAIN    web app domain   (default <username>.pythonanywhere.com)
  PA_APP_DIR   remote project directory   (default /home/<username>/clothe1store)

What it does:
  1. uploads the project files (skips local databases, caches, lab pages)
  2. backs up the current WSGI file and static mappings once (deploy-backup/ in the home dir)
  3. creates the web app if it does not exist, otherwise points it at the project directory
  4. writes the WSGI file, maps /static/, reloads the app and checks /api/health
"""
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.request
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = os.environ.get("PA_TOKEN", "").strip()
CANDIDATES = [u.strip() for u in os.environ.get("PA_USERNAME", "").split(",") if u.strip()]
HOST = os.environ.get("PA_HOST", "").strip()
if not TOKEN or not CANDIDATES:
    sys.exit("PA_TOKEN and PA_USERNAME must be set")


def _find_account():
    """Return (username, host) of the first candidate this token can access."""
    hosts = [HOST] if HOST else ["www.pythonanywhere.com", "eu.pythonanywhere.com"]
    seen = set()
    for user in CANDIDATES:
        if user.lower() in seen:
            continue
        seen.add(user.lower())
        for host in hosts:
            req = urllib.request.Request(f"https://{host}/api/v0/user/{user}/cpu/",
                                         headers={"Authorization": f"Token {TOKEN}"})
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    if r.status == 200:
                        return user, host
            except Exception:  # noqa: BLE001
                pass
    sys.exit(f"the token does not match any of: {', '.join(CANDIDATES)} (set the PA_USERNAME input)")


import urllib.parse  # noqa: E402
USER, HOST = _find_account()
print(f"→ account: {USER} on {HOST}")
DOMAIN = os.environ.get("PA_DOMAIN", f"{USER}.pythonanywhere.com")
APP_DIR = os.environ.get("PA_APP_DIR", f"/home/{USER}/clothe1store")
PYVER = os.environ.get("PA_PYTHON", "python310")
API = f"https://{HOST}/api/v0/user/{USER}"
WSGI_PATH = f"/var/www/{DOMAIN.replace('.', '_')}_wsgi.py"

INCLUDE = ["app.py", "alsaleem_analytics.py", "wsgi.py", "requirements.txt", "data/__init__.py", "data/catalog.py", "data/locale_ar.py", "templates", "static", "visitor_dashboard"]
SKIP_SUFFIX = (".db", ".db-journal", ".pyc")
SKIP_NAMES = {"_lab.html", "__pycache__", ".DS_Store"}


def call(method, path, data=None, files=None, raw=False, ok=(200, 201, 204)):
    url = path if path.startswith("http") else API + path
    headers = {"Authorization": f"Token {TOKEN}"}
    body = None
    if files:
        boundary = uuid.uuid4().hex
        parts = []
        for name, (fname, content) in files.items():
            ctype = mimetypes.guess_type(fname)[0] or "application/octet-stream"
            parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{fname}\"\r\n"
                         f"Content-Type: {ctype}\r\n\r\n".encode() + content + b"\r\n")
        body = b"".join(parts) + f"--{boundary}--\r\n".encode()
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    elif data is not None:
        body = urllib.parse.urlencode(data, doseq=True).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                payload = r.read()
                if r.status not in ok:
                    raise RuntimeError(f"{method} {path}: HTTP {r.status}")
                if raw:
                    return payload
                return json.loads(payload) if payload else {}
        except urllib.error.HTTPError as e:
            if e.code in ok:
                return {}
            if e.code == 404 and method == "GET":
                return None
            if e.code >= 500 and attempt < 3:
                time.sleep(2 * (attempt + 1))
                continue
            raise RuntimeError(f"{method} {path}: HTTP {e.code} {e.read()[:300]!r}") from None
        except urllib.error.URLError:
            if attempt < 3:
                time.sleep(2 * (attempt + 1))
                continue
            raise


import urllib.parse  # noqa: E402  (used by call)


def project_files():
    for item in INCLUDE:
        full = os.path.join(ROOT, item)
        if os.path.isfile(full):
            yield item
            continue
        for dirpath, dirnames, filenames in os.walk(full):
            dirnames[:] = [d for d in dirnames if d not in SKIP_NAMES]
            for f in filenames:
                if f in SKIP_NAMES or f.endswith(SKIP_SUFFIX):
                    continue
                yield os.path.relpath(os.path.join(dirpath, f), ROOT)


def upload(remote_path, content, name):
    call("POST", f"/files/path{remote_path}", files={"content": (name, content)})


def main():
    print(f"→ deploying to https://{DOMAIN} ({APP_DIR})")
    files = list(project_files())
    for i, rel in enumerate(files, 1):
        with open(os.path.join(ROOT, rel), "rb") as fh:
            upload(f"{APP_DIR}/{rel}", fh.read(), os.path.basename(rel))
        print(f"  [{i:>3}/{len(files)}] {rel}")

    password = os.environ.get("VISITS_PASSWORD", "").strip()
    if password:
        upload(f"{APP_DIR}/data/.visits_password", password.encode(), ".visits_password")
    alsaleem_password = os.environ.get("ALSALEEM_VISITS_PASSWORD", "").strip()
    if alsaleem_password:
        upload(f"{APP_DIR}/data/.alsaleem_visits_password", alsaleem_password.encode(), ".alsaleem_visits_password")
    apps = call("GET", "/webapps/") or []
    app = next((a for a in apps if a["domain_name"] == DOMAIN), None)

    # one-time backup of whatever the web app served before KALDR took it over
    if app and app.get("source_directory") != APP_DIR:
        stamp = time.strftime("%Y%m%d-%H%M%S")
        old_wsgi = call("GET", f"/files/path{WSGI_PATH}", raw=True)
        statics = call("GET", f"/webapps/{DOMAIN}/static_files/") or []
        backup = {"webapp": app, "static_files": statics}
        base = f"/home/{USER}/deploy-backup/{stamp}"
        if old_wsgi:
            upload(f"{base}/previous_wsgi.py", old_wsgi, "previous_wsgi.py")
        upload(f"{base}/previous_webapp.json", json.dumps(backup, indent=2).encode(), "previous_webapp.json")
        print(f"  backed up previous web app config to {base}/")

    if not app:
        call("POST", "/webapps/", data={"domain_name": DOMAIN, "python_version": PYVER})
        print("  created web app")

    wsgi = f'''# KALDR — generated by deploy/deploy_pythonanywhere.py
import sys
path = "{APP_DIR}"
if path not in sys.path:
    sys.path.insert(0, path)
from app import app as application  # noqa
'''
    upload(WSGI_PATH, wsgi.encode(), os.path.basename(WSGI_PATH))
    call("PATCH", f"/webapps/{DOMAIN}/", data={"source_directory": APP_DIR, "working_directory": APP_DIR,
                                                "force_https": "true"})

    statics = call("GET", f"/webapps/{DOMAIN}/static_files/") or []
    want = f"{APP_DIR}/static"
    existing = next((s for s in statics if s["url"] == "/static/"), None)
    if existing and existing["path"] != want:
        call("PATCH", f"/webapps/{DOMAIN}/static_files/{existing['id']}/", data={"url": "/static/", "path": want})
    elif not existing:
        call("POST", f"/webapps/{DOMAIN}/static_files/", data={"url": "/static/", "path": want})

    call("POST", f"/webapps/{DOMAIN}/reload/")
    print("  reloaded")

    for attempt in range(10):
        time.sleep(3)
        try:
            with urllib.request.urlopen(f"https://{DOMAIN}/api/health", timeout=30) as r:
                if r.status == 200 and b'"ok"' in r.read():
                    print(f"✓ live at https://{DOMAIN}")
                    return
        except Exception as e:  # noqa: BLE001
            last = e
    print(f"! deployed, but the health check did not pass yet ({last})")


if __name__ == "__main__":
    main()
