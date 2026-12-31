# Chrome Web Store listing

**Category:** Tools. **Language:** English. **Visibility:** start with Unlisted or Private to try the store version first.

## Description

BaitCheck marks videos on your YouTube home page whose title or thumbnail may not match what the video delivers.

It compares the title and thumbnail with the video's captions. If they don't seem to match, a label appears next to the title: "Likely clickbait" for a strong sign, or "Might be clickbait" when it is uncertain. Hover over the label to see the score.

Good to know:
• Warnings are AI estimates and can be wrong.
• BaitCheck was tested on Bengali videos. It may be less accurate in other languages.
• Videos without captions, Shorts and live streams are not checked.
• There is a daily limit on new checks.

BaitCheck is off until you agree to turn it on. It then sends the ID, title and captions of videos in view on your home page to the BaitCheck server, which uses a Google AI model through OpenRouter. It does not send your name, Google account, cookies, watch history or searches.

BaitCheck is not affiliated with YouTube or Google.

## Privacy tab

- **Single purpose:** Mark videos on the YouTube home page whose title or thumbnail may be clickbait.
- **storage:** Remembers whether the user has turned BaitCheck on.
- **Host permission (baitcheck.maryamzaina96.workers.dev):** Sends video details to the BaitCheck server and receives the score.
- **Content script on www.youtube.com:** Reads video titles and links on the home page, gets captions and adds the warning label.
- **Remote code:** No.
- **Data collected:** tick **Web history** (videos shown on the home page) and **Website content** (titles and captions). The server also handles IP addresses for the daily limit; tick **Location** only if the form's definition there includes IP addresses.
- **Certifications:** not sold; not used for unrelated purposes; not used for creditworthiness.
- **Privacy policy URL:** https://baitcheck.maryamzaina96.workers.dev/privacy

## Images

- Icon: extension/icons/128.png
- Screenshot (1280×800): store/welcome-1280x800.png. Add one of a real YouTube home page with a warning on it.

## Submission checklist

Ready:

- [x] Manifest V3, with one permission and one host. No remote code.
- [x] Description under 132 characters.
- [x] 128×128 icon with the recommended padding.
- [x] In-extension disclosure and an explicit "Agree and turn on" before any data is sent.
- [x] Public HTTPS privacy policy with the Limited Use statement.
- [x] One 1280×800 screenshot.
- [x] Zip built for production by `node scripts/build.mjs`.

Before submitting:

- [ ] Try the built extension on a signed-in YouTube home page.
- [ ] Take a 1280×800 screenshot of it. Hide account details, and avoid showing a real creator labelled as clickbait.
- [ ] Register as a Chrome Web Store developer (one-time fee) and verify the contact email. It is shown publicly.
- [ ] Upload the zip and fill in the forms from this file.
- [ ] Optional: a 440×280 promo tile. Items without one are listed after those that have one.
- [ ] Choose the visibility and submit.
- [ ] Set `ALLOWED_ORIGIN` to the assigned ID (see docs/DEPLOYMENT.md).

Review risk: captions come from an undocumented YouTube endpoint, which reviewers or YouTube may object to.
