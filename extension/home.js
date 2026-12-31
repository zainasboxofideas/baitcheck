(() => {
  const selector = [
    "ytd-rich-item-renderer", "ytd-rich-grid-media", "yt-lockup-view-model",
    "ytd-video-renderer", "ytd-compact-video-renderer", "ytd-grid-video-renderer",
    "ytd-playlist-video-renderer", "ytd-playlist-panel-video-renderer",
    "ytd-playlist-video-row-renderer", "ytd-channel-video-player-renderer",
    "ytd-video-card-renderer", "ytd-structured-description-video-lockup-renderer",
    "ytd-watch-metadata h1", "ytd-video-primary-info-renderer h1",
    "a.ytp-ce-video", "a.ytp-videowall-still"
  ].join(",");
  const excluded = [
    "ytd-shorts", "ytd-reel-shelf-renderer", "ytd-reel-item-renderer", "ytm-shorts-lockup-view-model",
    "ytm-shorts-lockup-view-model-v2", "ytd-ad-slot-renderer", "ytd-promoted-video-renderer",
    "ytd-promoted-sparkles-web-renderer", "ytd-display-ad-renderer", "[hidden]"
  ].join(",");
  const tracked = new Map();
  const visible = new Set();
  const results = new Map();
  const active = new Set();
  const dwell = new Map();
  let everywhere = false;
  const shortsPage = () => /(^|\/)shorts(?:\/|$)/i.test(location.pathname);
  const allowed = () => enabled && !document.hidden &&
    (location.pathname === "/" || (everywhere && !shortsPage()));
  const LIMITS = ["daily limit reached", "daily budget used up", "budget used up"];
  const level = score => score > 0.75 ? "likely" : score > 0.5 ? "might" : null;
  const LABELS = {likely: "Likely clickbait", might: "Might be clickbait"};
  let enabled = false;
  let paused = 0;
  let timer;

  function read(card) {
    if (card.closest(excluded) || card.querySelector('a[href^="/shorts/"], a[href*="youtube.com/shorts/"], [overlay-style="SHORTS"]')) return;
    let url, label, anchor;
    if (card.matches("h1")) {
      url = new URL(location.href);
      const current = card.closest("ytd-watch-flexy")?.getAttribute("video-id");
      if (current && current !== url.searchParams.get("v")) return;
      label = card;
      anchor = card;
    } else {
      const link = card.matches("a") ? card : card.querySelector(
        'a.yt-lockup-metadata-view-model__title, h3 a[href*="/watch?"], a#video-title-link, a#video-title, a#wc-endpoint, a#thumbnail[href*="/watch?"]'
      );
      if (!link?.href) return;
      url = new URL(link.href, location.origin);
      label = card.querySelector("#video-title, .ytp-ce-video-title, .ytp-videowall-still-info-title") || link;
      anchor = label.closest("h3") || label;
    }
    const id = url.pathname === "/watch" ? url.searchParams.get("v") :
      url.pathname.match(/^\/live\/([\w-]{11})$/)?.[1];
    const title = (label.title || label.textContent || "").trim();
    if (url.origin !== location.origin || !/^[\w-]{11}$/.test(id || "") || !title) return;
    return {id, title, key: id + ":" + title, anchor};
  }

  function paint(card, video, result) {
    const entry = tracked.get(card);
    const found = level(result.score);
    if (entry.badge?.isConnected || !found) return;
    const badge = document.createElement("span");
    badge.className = "baitcheck-warning baitcheck-" + found;
    badge.textContent = LABELS[found];
    badge.title = "BaitCheck score: " + Math.round(result.score * 100) + " out of 100. This is an AI estimate and can be wrong.";
    video.anchor.after(badge);
    entry.badge = badge;
  }

  async function check(video) {
    active.add(video.key);
    try {
      const captions = await getCaptions(video.id);
      if (!allowed() || ![...visible].some(card => tracked.get(card)?.key === video.key &&
          card.isConnected && read(card)?.key === video.key)) return;
      const result = captions
        ? await chrome.runtime.sendMessage({id: video.id, title: video.title, ...captions})
        : {status: "without captions"};
      if (LIMITS.includes(result.status)) paused = Date.now() + 10 * 60 * 1000;
      else results.set(video.key, result);
    } catch {
      results.set(video.key, {status: "not checked (connection problem)"});
    } finally {
      active.delete(video.key);
      schedule();
    }
  }

  const observer = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!tracked.has(e.target)) continue;
      clearTimeout(dwell.get(e.target));
      dwell.delete(e.target);
      if (!e.isIntersecting) visible.delete(e.target);
      // Skip videos the viewer only scrolls past. Each check costs money.
      else dwell.set(e.target, setTimeout(() => {
        dwell.delete(e.target);
        visible.add(e.target);
        schedule();
      }, 800));
    }
  });

  function scan() {
    timer = undefined;
    const cards = new Set();
    if (allowed()) {
      for (const card of document.querySelectorAll(selector)) {
        if (!card.closest(excluded) && !card.parentElement.closest(selector)) cards.add(card);
      }
    }
    for (const [card, entry] of tracked) {
      if (cards.has(card)) continue;
      observer.unobserve(card);
      clearTimeout(dwell.get(card));
      dwell.delete(card);
      visible.delete(card);
      entry.badge?.remove();
      tracked.delete(card);
    }
    for (const card of cards) {
      if (!tracked.has(card)) {
        tracked.set(card, {});
        observer.observe(card);
      }
      const entry = tracked.get(card);
      if (!visible.has(card) && !entry.badge) continue;
      const video = read(card);
      if (video?.key !== entry.key || entry.anchor !== video?.anchor) {
        entry.badge?.remove();
        tracked.set(card, {key: video?.key, anchor: video?.anchor});
      }
      if (!video || !visible.has(card)) continue;
      const result = results.get(video.key);
      if (result) paint(card, video, result);
      else if (!active.has(video.key) && active.size < 4 && Date.now() > paused) check(video);
    }
  }

  function schedule() {
    timer ??= setTimeout(scan, 100);
  }

  new MutationObserver(schedule).observe(document.body, {
    childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["href", "title", "video-id", "hidden"]
  });
  document.addEventListener("yt-navigate-finish", schedule);
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("popstate", schedule);
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message !== "summary") return;
    const counts = {};
    for (const card of visible) {
      const result = results.get(tracked.get(card)?.key);
      if (!result) continue;
      const label = LABELS[level(result.score)]?.toLowerCase() ?? (result.score != null ? "with no warning" : result.status);
      counts[label] = (counts[label] || 0) + 1;
    }
    reply({counts, shorts: shortsPage(), paused: Date.now() < paused});
  });
  chrome.storage.onChanged.addListener(changes => {
    if (changes.enabled) enabled = Boolean(changes.enabled.newValue);
    if (changes.everywhere) everywhere = Boolean(changes.everywhere.newValue);
    schedule();
  });
  chrome.storage.local.get(["enabled", "everywhere"]).then(stored => {
    enabled = Boolean(stored.enabled);
    everywhere = Boolean(stored.everywhere);
    schedule();
  });
})();
