(() => {
  const selector = "ytd-rich-item-renderer, ytd-rich-grid-media, yt-lockup-view-model";
  const tracked = new Map();
  const visible = new Set();
  const results = new Map();
  const active = new Set();
  const dwell = new Map();
  const onHome = () => enabled && location.pathname === "/";
  const LIMITS = ["daily limit reached", "daily budget used up", "budget used up"];
  const level = score => score > 0.75 ? "likely" : score > 0.5 ? "might" : null;
  const LABELS = {likely: "Likely clickbait", might: "Might be clickbait"};
  let enabled = false;
  let paused = 0;
  let timer;

  function read(card) {
    const link = card.querySelector('a.yt-lockup-metadata-view-model__title, h3 a[href*="/watch?"], a#video-title-link, a#video-title');
    if (!link?.href) return;
    const url = new URL(link.href);
    const id = url.searchParams.get("v");
    const title = (link.title || link.textContent).trim();
    if (url.origin !== location.origin || url.pathname !== "/watch" || !/^[\w-]{11}$/.test(id || "") || !title) return;
    return {id, title, key: id + ":" + title, anchor: link.closest("h3") || link};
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
      if (!enabled) return;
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
      clearTimeout(dwell.get(e.target));
      dwell.delete(e.target);
      if (!e.isIntersecting) visible.delete(e.target);
      // Skip videos the viewer only scrolls past. Each check costs money.
      else dwell.set(e.target, setTimeout(() => { visible.add(e.target); schedule(); }, 800));
    }
  });

  function scan() {
    timer = undefined;
    const cards = new Set();
    if (onHome()) {
      for (const card of document.querySelectorAll(selector)) {
        if (!card.parentElement.closest(selector)) cards.add(card);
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
    childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["href", "title"]
  });
  document.addEventListener("yt-navigate-finish", schedule);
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
    reply({counts, paused: Date.now() < paused});
  });
  chrome.storage.onChanged.addListener(changes => {
    if (!changes.enabled) return;
    enabled = Boolean(changes.enabled.newValue);
    schedule();
  });
  chrome.storage.local.get("enabled").then(stored => {
    enabled = Boolean(stored.enabled);
    schedule();
  });
})();
