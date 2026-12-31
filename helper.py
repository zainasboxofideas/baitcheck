"""Loopback-only Gemini Decision 2 bridge for the YouTube Home extension."""
import argparse
import base64
import csv
import json
import math
import os
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
import uvicorn
import yt_dlp
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

ROOT = Path(__file__).resolve().parent
SPEC = json.loads((ROOT / "rubric.json").read_text())
ENDPOINT = "https://openrouter.ai/api/v1/decisions"


def score(answers, spec=SPEC):
    logit = spec["intercept"]
    for name, weight in spec["weights"].items():
        p = answers.get(name)
        if type(p) not in (float, int) or not 0 <= p <= 1:
            return None
        logit += weight * p
    return 1 / (1 + math.exp(-logit))


def saved_scores(dataset):
    labels = dataset / "data/labeled/labeled_3x_2026-12-30.csv"
    records = dataset / "bench/results/decisions/google__gemini-decision-2__rubric.jsonl"
    if not labels.exists() or not records.exists():
        return {}
    with labels.open(encoding="utf8") as f:
        titles = {r["video_id"]: r["title"].strip() for r in csv.DictReader(f)}
    saved = {}
    with records.open(encoding="utf8") as f:
        for line in f:
            row = json.loads(line)
            vid = row["video_id"]
            p = score(row.get("answers") or {})
            if vid in titles and p is not None:
                saved[vid, titles[vid]] = p
    return saved


def get_captions(vid):
    options = dict(skip_download=True, quiet=True, no_warnings=True, socket_timeout=12,
                   retries=1, extractor_retries=1, noplaylist=True, ignore_no_formats_error=True,
                   js_runtimes={"node": {}, "deno": {}})
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info("https://www.youtube.com/watch?v=" + vid, download=False)
        if info.get("is_live"):
            return None
        auto = info.get("automatic_captions") or {}
        original = {k: v for k, v in auto.items() if k.endswith("-orig")}
        for tracks in (info.get("subtitles") or {}, original, auto):
            languages = dict.fromkeys([info.get("language"), "bn", "en", *tracks])
            for lang in languages:
                for track in tracks.get(lang, []):
                    if track["ext"] != "json3" or "tlang=" in track["url"]:
                        continue
                    with ydl.urlopen(track["url"]) as response:
                        events = json.loads(response.read()).get("events", [])
                    text = "".join(s.get("utf8", "") for e in events for s in e.get("segs") or [])
                    if text.strip():
                        return lang.removesuffix("-orig"), " ".join(text.split()), info["title"]
    return None


def decide(vid, title, key, english=None):
    captions = get_captions(vid)
    if not captions:
        return {"status": "no captions"}
    lang, transcript, _ = captions
    jpeg = thumbnail(vid)
    if jpeg is None:
        return {"status": "no thumbnail"}
    answers = rubric_answers(title, lang, transcript, jpeg, key)
    if answers is None:
        return {"status": "incomplete answer"}
    model = english if english and lang.split("-")[0] == "en" else SPEC
    return {"status": "scored", "score": score(answers, model)}


def thumbnail(vid):
    img = requests.get(f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg", timeout=12)
    img.raise_for_status()
    if not img.content.startswith(b"\xff\xd8"):
        return None
    return img.content


def rubric_answers(title, lang, transcript, jpeg, key):
    image = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()
    if len(transcript) > 100000:
        transcript = transcript[:70000] + " [… middle of transcript omitted …] " + transcript[-30000:]
    state = [
        "TITLE: " + title,
        "THUMBNAIL (image; may contain Bengali text):" if lang == "bn" else "THUMBNAIL (image):",
        {"type": "image_url", "image_url": {"url": image}},
        f"TRANSCRIPT (YouTube {lang} captions, may contain recognition errors): " + transcript,
    ]
    response = requests.post(ENDPOINT, headers={"Authorization": "Bearer " + key},
                             json={"model": SPEC["model"], "questions": SPEC["questions"], "state": state},
                             timeout=120, allow_redirects=False)
    response.raise_for_status()
    answers = response.json().get("answers") or {}
    values = {k: a.get("noul") for k, a in answers.items() if isinstance(a, dict)}
    return values if score(values) is not None else None


class Video(BaseModel):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{11}$")
    title: str = Field(min_length=1, max_length=500)


def create_app(saved, key=None, limit=25, english=None):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])
    pool = ThreadPoolExecutor(max_workers=2)
    jobs = {}
    lock = threading.Lock()

    @app.middleware("http")
    async def restrict(request: Request, call_next):
        origin = request.headers.get("origin", "")
        if origin and not re.fullmatch(r"chrome-extension://[a-p]{32}", origin):
            return Response(status_code=403)
        return await call_next(request)

    @app.get("/status")
    def status():
        return {"english": bool(english), "saved": len(saved), "live": bool(key), "remaining": limit - len(jobs)}

    @app.post("/score")
    def lookup(video: Video):
        item = video.id, video.title.strip()
        if item in saved:
            return {"status": "saved", "score": saved[item]}
        if not key:
            return {"status": "offline only"}
        with lock:
            if item not in jobs:
                if len(jobs) >= limit:
                    return {"status": "limit reached"}
                jobs[item] = pool.submit(decide, *item, key, english)
            job = jobs[item]
        if not job.done():
            return {"status": "pending"}
        if isinstance(job.exception(), requests.HTTPError):
            return {"status": f"HTTP {job.exception().response.status_code}"}
        if job.exception():
            return {"status": "request failed"}
        return job.result()

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env")
    parser.add_argument("--limit", type=int, default=25)
    parser.add_argument("--dataset", type=Path, default=ROOT.parent / "clickbait-dataset")
    args = parser.parse_args()
    key = None
    if args.live:
        load_dotenv(args.env_file)
        key = os.getenv("OPENROUTER_API_KEY")
        if not key or args.limit < 1:
            parser.error("Live scoring requires OPENROUTER_API_KEY and a positive limit")
    saved = saved_scores(args.dataset)
    print(f"{len(saved)} saved scores. Live video limit: {args.limit if key else 0}")
    path = ROOT / "english.json"
    english = json.loads(path.read_text()) if path.exists() else None
    uvicorn.run(create_app(saved, key, args.limit, english), host="127.0.0.1", port=8765, access_log=False)
