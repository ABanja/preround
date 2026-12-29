"""Makes a signed-up, email-confirmed user an admin: python scripts/make_admin.py person@example.com"""
import sys
from common import PROJECT, call, must

if len(sys.argv) != 2:
    raise SystemExit(__doc__)
users = must(call("POST", f"https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:lookup", {"email": [sys.argv[1]]}), "Lookup").get("users")
if not users:
    raise SystemExit("No account with that email. Sign up on the site first.")
if not users[0].get("emailVerified"):
    raise SystemExit("That email isn't confirmed yet. Use the link in the email first.")
must(call("PATCH", f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/admins/{users[0]['localId']}", {"fields": {}}), "Adding admin")
print("Done. Refresh the site to see the Admin tab.")
