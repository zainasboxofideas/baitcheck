# Deployment

## Deploy the server

```sh
cd server
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put OPENROUTER_API_KEY
```

Then, from the repository root, build the extension with the address that `deploy` prints:

```sh
node scripts/build.mjs https://baitcheck.<subdomain>.workers.dev
```

This writes `dist/extension` (for **Load unpacked** at `chrome://extensions`) and a zip for the Chrome Web Store. `store/listing.md` has the text for the store forms. After the store assigns an ID, set `ALLOWED_ORIGIN` to `chrome-extension://<id>` and deploy again. This blocks other websites and casual misuse, but a script can fake the header, so the spending limits remain the real protection.

## Spending limits

Set in `server/wrangler.jsonc`; run `npm run deploy` after a change.

| Setting | Default | Meaning |
|---|---|---|
| `TOTAL_BUDGET_USD` | 15 | All spending since the first deployment |
| `DAILY_BUDGET_USD` | 0.50 | All users together, per UTC day |
| `CHECKS_PER_USER_PER_DAY` | 60 | Per IP address, per UTC day. Cached results are free and do not count |

The benchmark averaged $0.00059 per check, so $15 is about 25,000 checks. Also set a credit limit on the OpenRouter key itself, as a backstop that does not depend on this code.

## Caption access

The caption request uses YouTube's undocumented player endpoint with its Android client, as yt-dlp does. YouTube can change or block it at any time. If all videos show "connection problem" or "without captions", start with `extension/captions.js`.
