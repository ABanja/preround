# Preround

A listing service that connects premeds with practices, physicians and hiring or volunteer agencies. Students browse, apply, message, log hours and join a residency-style match. Organizations post, review applicants, make offers and verify hours. It's always free for students.

**Site:** https://abanja.github.io/preround/

## How it works

- `site/` is the whole website: plain HTML, CSS and JavaScript with no build step, served by GitHub Pages.
- Accounts and data live in Firebase (project `preround-4791`, free tier).
- `firestore.rules` decides who can read or change what. The browser is never trusted. **Pushing doesn't deploy rules;** run `python scripts/setup.py --rules` after changing them.
- `site/js/match.js` is the match: applicant-proposing deferred acceptance.

The values in `site/js/config.js` identify the Firebase project. They're public by design and aren't secrets. In Google Cloud, the key only accepts requests from `abanja.github.io` and `preround-4791.firebaseapp.com`, and only for Firestore, Identity Toolkit and Token Service. If you add a custom domain, add it to the key's website list and to Firebase's authorized domains, or sign-in will stop working.

## Set up

Needs Python 3 and a signed-in `gcloud`.

1. At https://console.firebase.google.com, add Firebase to the existing project `preround-4791` and accept the terms.
2. In Authentication, press **Get started**.
3. Run `python scripts/setup.py`, then commit and push `site/js/config.js`.
4. Sign up on the site, confirm your email, then run `python scripts/make_admin.py you@example.com`.

## Running the service

The Admin tab is where you verify organizations, handle reports, open a match and publish its results. Before verifying an organization, call a number you found independently, not only the one it gave you.

There are no email notifications for applications or messages; people see them when they open the site.

## Tests

Needs Node, Java 25 and Chrome. Run `npm ci`, then:

- `npm run test:unit`: the match algorithm
- `npm run test:rules`: the database rules
- `npm run test:e2e`: the full journey in a real browser

Tests use local emulators, never live data. The rules and e2e suites share a port, so run them one at a time.
