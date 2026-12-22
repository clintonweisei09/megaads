<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/07aade53-9cd8-4c19-884c-06b697c1a4bd

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Deploy on Render

1. Create a new Blueprint in Render from this GitHub repository.
2. Set `SUPER_ADMIN_PASSWORDS` when prompted. The Blueprint generates session and credential-encryption secrets.
3. Use the Render service URL for the full app. GitHub Pages only hosts the frontend and cannot provide the authentication API.

## Shared account testing

The Super Admin workspace saves account records to the configured Firebase Firestore database. In Render, set `FIREBASE_SERVICE_ACCOUNT_JSON` to a service-account JSON key for the same Firebase project, then set `CLIENT_VIEWER_USERNAME` and `CLIENT_VIEWER_PASSWORD` for a separate, read-only client login. Keep these values in Render's environment settings, not in source control or chat.

For the Super Admin's one-account quick setup, optionally set `DEFAULT_ACCOUNT_USERNAME`, `DEFAULT_ACCOUNT_EMAIL`, and `DEFAULT_ACCOUNT_PASSWORD` in Render. These values are returned only to an authenticated Super Admin when starting a single account; the password must never be committed to source control or shared in chat.

The Client Viewer can inspect account details and reveal stored credentials, but cannot create or modify records. Account passwords are encrypted with `CREDENTIAL_ENCRYPTION_KEY` before they are stored; keep that Render secret stable so existing credentials remain decryptable.
