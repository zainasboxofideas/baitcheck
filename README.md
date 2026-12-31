<p align="center">
  <img src="docs/images/banner.png" alt="BaitCheck: know before you click. An illustrated YouTube feed with one video marked Likely clickbait." width="100%">
</p>

<p align="center">
  <b>A Chrome extension that warns you when a YouTube title or thumbnail may not match the video.</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Chrome-116%2B-a73f12" alt="Chrome 116 or later">
  <img src="https://img.shields.io/badge/Manifest-V3-a73f12" alt="Manifest V3">
  <img src="https://img.shields.io/badge/Server-Cloudflare%20Workers-a73f12" alt="Runs on Cloudflare Workers">
  <img src="https://img.shields.io/badge/Status-pre--release-625951" alt="Status: pre-release">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#accuracy">Accuracy</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#development">Development</a>
</p>

---

## Why BaitCheck

Most clickbait detectors judge the headline. BaitCheck checks the promise against the content: it compares the title and thumbnail with what is actually said in the video. A dramatic title is fine if the video delivers.

- **Warnings where you browse.** A small label appears next to the title across desktop YouTube.
- **Checks the thumbnail too.** An honest title with a misleading image can still be flagged.
- **Off until you agree.** Nothing is sent until you turn it on, and one click turns it off.
- **No account or API key.** Install it and turn it on.

## Install

BaitCheck is not in the Chrome Web Store yet. The server is live, so you can try the extension now:

1. Download the `baitcheck` zip from [Releases](https://github.com/zainasboxofideas/baitcheck/releases) and unzip it into a folder you will keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select that folder.

Copies installed this way do not update themselves.

<p align="center">
  <img src="docs/images/welcome.png" alt="The BaitCheck welcome page, which explains what is sent and has an Agree and turn on button" width="720">
</p>

## How it works

```mermaid
flowchart LR
    A["Video stays in view<br>on desktop YouTube"] --> B["Your browser<br>gets the captions"]
    B --> C["BaitCheck server<br>checks the cache"]
    C --> D["AI model scores it<br>from 0 to 100"]
    D --> E["Over 75:<br>Likely clickbait"]
    D --> F["Over 50, up to 75:<br>Might be clickbait"]
```

The model gets the title, thumbnail and captions and answers [one question](server/src/question.json): is this video clickbait? The question defines clickbait as a gap between what is promised and what is delivered, so sensational style alone doesn't count.

Checks include Home, search results, channels, subscriptions, playlists, History, watch pages and recommendations. Video details can reveal what you search for or watch. Existing users keep Home-only checks until they agree to broaden coverage in the setup page.

Shorts, live streams and videos without captions are not checked. New checks depend on available OpenRouter credit.

## Accuracy

| Bengali benchmark, 5,000 videos | Result |
|---|---|
| Accuracy at the 50 cutoff | 75.1% |
| Macro-F1 at the 50 cutoff | 0.746 |
| **Likely clickbait** labels that people agreed with | 80% |
| **Might be clickbait** labels that people agreed with | 50% |
| Labels | Majority vote of 3 people per video |

Results are from [BanglaTubeBait](https://huggingface.co/datasets/bruteforcebun/bengali-youtube-clickbait-5k), where 53% of videos are clickbait. The model was used as is, without fine-tuning. On a feed with less clickbait, more of the warnings will be wrong. **Other languages have not been validated.** A warning is an estimate, not a fact check, and a video without a warning may not have been checked.

[More about the model and training →](docs/MODEL.md)

## Privacy

| Sent to check a video | Never sent |
|---|---|
| Video ID and title | Name or Google account |
| Captions and their language | Cookies |
| | Page URLs or search queries |

The server passes the title, thumbnail and captions to a Google AI model through OpenRouter. Cloudflare processes IP addresses for delivery. BaitCheck does not track usage by IP. Scores are cached for up to 30 days with no record of who asked. Read the full [privacy policy](https://baitcheck.maryamzaina96.workers.dev/privacy).

## Development

To run your own server, you need Node 22 or later and an [OpenRouter](https://openrouter.ai) API key. Live checks cost about $0.0006 each.

```sh
git clone https://github.com/zainasboxofideas/baitcheck.git
cd baitcheck/server
npm install
echo 'OPENROUTER_API_KEY=your-key' > .dev.vars
npx wrangler dev
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `extension` folder, which uses the local server. Pushing to `main` [deploys to production](docs/DEPLOYMENT.md).

| Path | Contents |
|---|---|
| [`extension/`](extension) | The Chrome extension, in plain JavaScript |
| [`server/`](server) | Cloudflare Worker: scoring and cache |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Production setup, spending limits and builds |
| [`docs/MODEL.md`](docs/MODEL.md) | Model, language coverage and English training |
| [`store/`](store) | Chrome Web Store listing |
| `helper.py`, `train.py` | Earlier local server and the training tools |

### Tests

```sh
node test_home.cjs                 # extension on simulated YouTube pages
(cd server && npm test)            # scoring, caching and provider errors
python -m pip install -r requirements-training.txt
python -m unittest -v              # training tools
```

The tests make no paid requests.

## Credits

The clickbait question and accuracy figures come from BanglaTubeBait, whose labels and annotations are licensed [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).

BaitCheck is not affiliated with YouTube or Google.
