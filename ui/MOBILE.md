# HTA mobile and web entry

HTA uses a single responsive React app. The mobile version installs from the HTTPS website and launches in a standalone window. Android users can choose Install app in Chrome. On iPhone, use Share and Add to Home Screen in Safari.

## Deployment

Use the ui directory as the Vercel root. Set VITE_HTA_FIREBASE_AUTH=true and VITE_FIREBASE_WEB_API_KEY to the HTA Web public identifier. Set HTA_FIREBASE_AUTH_ENABLED=true and supply the server-only Firestore credentials described in FIREBASE.md in the same environment before releasing. Never put server credentials in client variables. Explicit false retains legacy mode.

## Local preview

The local preview at localhost:4197 uses real Firebase Authentication with temporary local Firestore data. During development VITE_HTA_LOCAL_PREVIEW=true connects Vite to that local verification server and the emulator on port 8195. Keep this flag in .env.development.local only. A phone cannot reach the computer via localhost.

## Acceptance checks

Open a fresh browser profile and a direct link to /assistant. Both should show sign-in. Check registration with mismatched passwords, recovery, Google sign-in and sign-out. Install from the deployed HTTPS URL and launch from the home screen. Test the offline message after the service worker activates. Authentication and data require connectivity. The worker stores no account or API responses.
