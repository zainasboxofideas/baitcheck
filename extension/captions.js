// Fetches a video's original-language captions from YouTube, without the viewer's sign-in.
async function getCaptions(id) {
  const options = {credentials: "omit", signal: AbortSignal.timeout(12000)};
  const response = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
    ...options,
    method: "POST",
    headers: {"Content-Type": "application/json"},
    // The web client's caption links come back empty outside the player. yt-dlp uses this client too.
    body: JSON.stringify({
      videoId: id,
      context: {client: {clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, hl: "en"}}
    })
  });
  if (!response.ok) throw Error("player " + response.status);
  const player = await response.json();
  const details = player.videoDetails;
  if (details?.isLive || details?.isShort || details?.isShorts ||
      player.microformat?.playerMicroformatRenderer?.canonicalUrl?.includes("/shorts/")) return null;
  const track = pickTrack(player.captions?.playerCaptionsTracklistRenderer);
  if (!track) return null;
  const url = new URL(track.baseUrl);
  if (url.origin !== "https://www.youtube.com") return null;
  url.searchParams.set("fmt", "json3");
  const captions = await fetch(url, options);
  if (!captions.ok) throw Error("captions " + captions.status);
  const {events = []} = await captions.json();
  let text = events.flatMap(e => e.segs || []).map(s => s.utf8 || "").join("").split(/\s+/).join(" ").trim();
  if (!text) return null;
  if (text.length > 100000) text = text.slice(0, 70000) + " [… middle of transcript omitted …] " + text.slice(-30000);
  return {lang: track.languageCode, transcript: text};
}

function pickTrack(list) {
  const tracks = list?.captionTracks || [];
  const base = code => code.split("-")[0];
  const auto = tracks.filter(t => t.kind === "asr");
  const manual = tracks.filter(t => t.kind !== "asr");
  // Dubbed videos list one automatic track per dub. Audio track ids ending in ".4" are the original.
  const audio = (list?.audioTracks || []).map(a => a.audioTrackId || "").find(a => a.endsWith(".4"));
  const original = audio ? base(audio) : auto.length === 1 ? base(auto[0].languageCode) : null;
  const same = t => base(t.languageCode) === original;
  return manual.find(same) || auto.find(same) || manual[0] || auto[0];
}
