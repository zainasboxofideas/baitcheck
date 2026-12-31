# Deployment

## Production

| | |
|---|---|
| Server | https://baitcheck.maryamzaina96.workers.dev |
| Privacy policy | https://baitcheck.maryamzaina96.workers.dev/privacy |
| Deploys | Automatically by Cloudflare on every push to `main` |
| Root directory | `/server` |
| Build command | `npm test` |
| Deploy command | `npx wrangler deploy` |
| Storage | Durable Object `LEDGER` (score cache) |

A failing test stops the deployment. Worker settings come from `server/wrangler.jsonc`, so change them there: values edited in the Cloudflare dashboard are overwritten by the next deployment.

### The API secret

`OPENROUTER_API_KEY` is stored encrypted in Cloudflare, not in this repository. It is listed under `secrets.required` in `wrangler.jsonc`, so a deployment fails if it is missing. Never add a variable with the same name to `vars`: that would delete the secret.

To replace the key, run `npx wrangler secret put OPENROUTER_API_KEY` in `server/`, or edit it in the dashboard, then revoke the old key on OpenRouter.

## Spending

OpenRouter enforces the limit on the API key. BaitCheck has no per-IP, daily or lifetime quota. All users share the key, so a single user could consume the remaining credit. Cached scores stay available without a model call.

## Build the extension

From the repository root:

```sh
node scripts/build.mjs                          # production server
node scripts/build.mjs http://127.0.0.1:8787    # local server
```

This writes `dist/extension` (for **Load unpacked** at `chrome://extensions`) and `dist/baitcheck-<version>.zip` for the Chrome Web Store. The `extension/` folder itself always uses the local server. Raise `version` in `extension/manifest.json` before each store update.

To publish the zip on GitHub, commit and push first, then run:

```sh
gh release create v<version> dist/baitcheck-<version>.zip --prerelease --generate-notes
```

The store steps are in [`store/listing.md`](../store/listing.md).

## After the store assigns an ID

Set `ALLOWED_ORIGIN` in `server/wrangler.jsonc` to `chrome-extension://<id>` and push. The server then refuses other websites and extensions, including copies installed from a GitHub release, which have a different ID. A script can still fake the header, so keep the OpenRouter key capped.

## Caption access

The caption request uses YouTube's undocumented player endpoint with its Android client, as yt-dlp does. YouTube can change or block it at any time. If all videos show "connection problem" or "without captions", start with `extension/captions.js`.
