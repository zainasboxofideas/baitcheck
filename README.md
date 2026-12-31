# BaitCheck for YouTube

A Chrome extension that adds a **Possible clickbait** warning to videos on the YouTube home page when the title or thumbnail may not match the content (score of 0.5 or higher). Shorts, live streams and videos without captions are not checked.

## How it works

1. `extension/` waits until a video has been in view for 0.8 seconds, then gets its captions from YouTube in the viewer's browser, without their sign-in.
2. It sends the video ID, title and captions to `server/`, a Cloudflare Worker. The Worker fetches the thumbnail, asks google/gemini-decision-2 on OpenRouter the ten questions in `rubric.json`, and combines the answers into a score.
3. The Worker holds the OpenRouter key, caches scores for 30 days and enforces the spending limits.

Nothing is sent until the viewer agrees on the welcome page.

The caption request uses YouTube's undocumented player endpoint with its Android client, as yt-dlp does. YouTube can change or block it at any time. If all videos show "connection problem" or "without captions", start with `extension/captions.js`.

## Spending limits

Set in `server/wrangler.jsonc`; run `npm run deploy` after a change.

| Setting | Default | Meaning |
|---|---|---|
| `TOTAL_BUDGET_USD` | 15 | All spending since the first deployment |
| `DAILY_BUDGET_USD` | 0.50 | All users together, per UTC day |
| `CHECKS_PER_USER_PER_DAY` | 60 | Per IP address, per UTC day. Cached results are free and do not count |

The benchmark averaged $0.00062 per check, so $15 is about 24,000 checks. Also set a credit limit on the OpenRouter key itself, as a backstop that does not depend on this code.

## Deploy the server

```sh
cd server
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put OPENROUTER_API_KEY
```

Then build the extension with the address that `deploy` prints:

```sh
node scripts/build.mjs https://baitcheck.<subdomain>.workers.dev
```

This writes `dist/extension` (for **Load unpacked** at `chrome://extensions`) and a zip for the Chrome Web Store. `store/listing.md` has the text for the store forms. After the store assigns an ID, set `ALLOWED_ORIGIN` to `chrome-extension://<id>` and deploy again. This blocks other websites and casual misuse, but a script can fake the header, so the limits above remain the real protection.

## Develop

`cd server && npx wrangler dev` with `OPENROUTER_API_KEY` in `server/.dev.vars`, then load `extension/` unpacked. It points to 127.0.0.1:8787. Live checks cost credits.

`helper.py` is the earlier local server. The published extension does not use it, but `train.py` imports it.

## Model and language coverage

rubric.json contains the ten v1.1 questions from ../clickbait-dataset/bench/run_decisions.py and the Gemini Decision 2 all_folds logistic coefficients from bench/results/decisions_coefficients.csv. These were fitted on [BanglaTubeBait](https://huggingface.co/datasets/bruteforcebun/bengali-youtube-clickbait-5k) (labels and annotations CC BY-NC 4.0). The benchmark reports 0.787 cross-validated macro-F1 on Bengali videos. Live inputs use current YouTube captions and thumbnails. Results on other languages are unvalidated. The score is an estimate of possible mismatch, not a fact check.

## English training

english-sample.csv contains 1,000 unique video IDs from 917 channels. english-reserve.csv contains another 1,000. Source: [davanstrien/YouTube-Commons-en-sample](https://huggingface.co/datasets/davanstrien/YouTube-Commons-en-sample), default/train, 41,970 rows. The CSV row indices are zero-based. Sampling took a 100-row block from each of 20 consecutive 2,098-row strata, with start offset floor(U * 1998) within each stratum. Both languages had to be en (original and transcription), with at least 80 words and valid IDs. After deduplication the pool was Fisher-Yates shuffled and split in half. Both passes start with seed 20261231 and draw U by updating the seed to (1664525 * seed + 1013904223) modulo 2^32 then dividing by 2^32. This is a clustered sample of Creative Commons videos, not a uniform sample of YouTube or its recommendations. Availability, current content and clickbait labels remain unverified.

Install requirements-training.txt in the Python environment. The following commands use the local workspace environment. Run from this directory.

```sh
../.venv/bin/python train.py collect --limit 2000
../.venv/bin/python train.py label --reviewer 1
../.venv/bin/python train.py label --reviewer 2
../.venv/bin/python train.py label --reviewer 3
../.venv/bin/python train.py features --env-file ../clickbait-dataset/.env --limit 1000
../.venv/bin/python train.py fit
```

- Collection stops at 1,000 usable examples, checking current captions with langdetect and saving thumbnails and transcripts locally in training-data/. Reruns skip completed items. Five consecutive extraction exceptions stop a run.
- Have three people review independently and sequentially, following ../clickbait-dataset/docs/RUBRIC.md. Compare title and thumbnail promises with delivery. The CLI opens the thumbnail and prints the transcript and watch URL. Use 1 for clickbait, 0 for fair, s to skip, q to pause. Each reviewer can resume. A label is the majority of three votes.
- Features sends up to the specified number of paid requests for fully labeled examples, reusing completed responses. Start small to estimate costs. The model answers are inputs to the classifier. Human votes provide the targets.
- Fit trains a separate English logistic regression using the Bengali benchmark's regularization strength. It reports five-fold macro-F1 with channels kept separate and compares the original weights on the same English cases. Check sample size, class balance and performance before deployment. helper.py uses a validated candidate for English captions if it is copied to english.json. The hosted server does not load it yet. This does not change Gemini's own parameters.

## Tests

```sh
../.venv/bin/python -m unittest -v
node test_home.cjs
(cd server && npm test)
```

These cover the scoring, budget and user limits under parallel requests, input checks, a synthetic fit and simulated homepage navigation. They do not connect to YouTube or OpenRouter.
