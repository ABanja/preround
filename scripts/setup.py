"""Connects the site to Firebase. Safe to run again.

  python scripts/setup.py --rules   only deploy the database rules
  python scripts/setup.py           rules, web app, sign-in and site/js/config.js
"""
import json, sys, time
from common import PROJECT, ROOT, SITE_DOMAIN, call, must

RULES = f"https://firebaserules.googleapis.com/v1/projects/{PROJECT}"
FB = "https://firebase.googleapis.com/v1beta1"
AUTH = f"https://identitytoolkit.googleapis.com/admin/v2/projects/{PROJECT}/config"
CONSOLE = f"https://console.firebase.google.com/project/{PROJECT}"

source = (ROOT / "firestore.rules").read_text(encoding="utf-8")
ruleset = must(call("POST", RULES + "/rulesets", {"source": {"files": [{"name": "firestore.rules", "content": source}]}}), "Uploading rules")["name"]
release = {"name": f"projects/{PROJECT}/releases/cloud.firestore", "rulesetName": ruleset}
code, _ = call("PATCH", RULES + "/releases/cloud.firestore", {"release": release})
if code == 404:
    must(call("POST", RULES + "/releases", release), "Releasing rules")
elif code >= 300:
    raise SystemExit(f"Releasing rules failed ({code})")
print("Database rules are live.")
if "--rules" in sys.argv:
    raise SystemExit

if call("GET", f"{FB}/projects/{PROJECT}")[0] >= 300:
    code, data = call("POST", f"{FB}/projects/{PROJECT}:addFirebase", {})
    if code >= 300:
        raise SystemExit("Firebase isn't on for this project yet. Open https://console.firebase.google.com, choose to add "
                         f"Firebase to an existing Google Cloud project, pick {PROJECT} and accept the terms. Then run this again.")
    for _ in range(20):
        if call("GET", f"{FB}/projects/{PROJECT}")[0] < 300:
            break
        time.sleep(2)

apps = must(call("GET", f"{FB}/projects/{PROJECT}/webApps"), "Listing web apps").get("apps", [])
if not apps:
    must(call("POST", f"{FB}/projects/{PROJECT}/webApps", {"displayName": "Preround"}), "Creating web app")
    for _ in range(20):
        apps = must(call("GET", f"{FB}/projects/{PROJECT}/webApps"), "Listing web apps").get("apps", [])
        if apps:
            break
        time.sleep(2)
if not apps:
    raise SystemExit("The web app is still being created. Run this again in a minute.")
cfg = must(call("GET", f"{FB}/{apps[0]['name']}/config"), "Reading web config")

code, auth = call("GET", AUTH)
if code >= 300:
    raise SystemExit(f"Sign-in isn't on yet. Open {CONSOLE}/authentication, press Get started, then run this again.")
domains = sorted(set(auth.get("authorizedDomains", [])) | {SITE_DOMAIN})
must(call("PATCH", AUTH + "?updateMask=signIn.email,authorizedDomains",
          {"signIn": {"email": {"enabled": True, "passwordRequired": True}}, "authorizedDomains": domains}), "Turning on email sign-in")

# These values identify the project and are public by design. Access is controlled by firestore.rules.
keep = {k: cfg[k] for k in ("apiKey", "authDomain", "projectId", "appId")}
(ROOT / "site/js/config.js").write_text("export const firebaseConfig = " + json.dumps(keep, indent=2) + ";\n", encoding="utf-8")
print("Wrote site/js/config.js. Commit and push it to go live.")
