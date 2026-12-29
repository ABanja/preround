"""Shared helpers: Google API calls using this computer's gcloud sign-in."""
import json, pathlib, shutil, subprocess, urllib.error, urllib.request

PROJECT = "preround-4791"
SITE_DOMAIN = "abanja.github.io"
ROOT = pathlib.Path(__file__).resolve().parent.parent
_token = None


def call(method, url, body=None):
    global _token
    if not _token:
        _token = subprocess.run([shutil.which("gcloud"), "auth", "print-access-token"],
                                capture_output=True, text=True, check=True).stdout.strip()
    req = urllib.request.Request(url, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {_token}", "x-goog-user-project": PROJECT,
                                          "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def must(result, what):
    code, data = result
    if code >= 300:
        raise SystemExit(f"{what} failed ({code}): {data.get('error', {}).get('message', data)}")
    return data
