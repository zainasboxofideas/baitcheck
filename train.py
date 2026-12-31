"""Collect, review, extract Gemini features and fit English scoring weights."""
import argparse
import csv
import json
import os
import time
import webbrowser
from pathlib import Path

from dotenv import load_dotenv
from helper import ROOT, SPEC, get_captions, rubric_answers, score, thumbnail

DATA = ROOT / "training-data"
NAMES = list(SPEC["weights"])


def sample():
    for filename in ("english-sample.csv", "english-reserve.csv"):
        with (ROOT / filename).open() as f:
            yield from csv.DictReader(f)


def save(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf8")
    tmp.replace(path)


def collect(limit):
    from langdetect import DetectorFactory, detect
    DetectorFactory.seed = 2026
    count = attempts = errors = 0
    for row in sample():
        vid = row["video_id"]
        path = DATA / (vid + ".json")
        if path.exists():
            count += 1
        elif attempts < limit:
            attempts += 1
            if attempts > 1:
                time.sleep(2)
            try:
                caps = get_captions(vid)
                if not caps:
                    continue
                lang, text, title = caps
                if lang.split("-")[0] != "en" or len(text.split()) < 80 or detect(text[:5000]) != "en":
                    continue
                image = thumbnail(vid)
                if not image:
                    continue
            except Exception as exc:
                print(vid, type(exc).__name__)
                errors += 1
                if errors >= 5:
                    raise SystemExit("Five extraction errors. Check connectivity and yt-dlp before retrying.")
                continue
            errors = 0
            path.with_suffix(".jpg").write_bytes(image)
            save(path, dict(row, title=title, transcript=text, lang=lang))
            count += 1
        if count == 1000:
            break
    print(count, "complete examples")


def records():
    for row in sample():
        path = DATA / (row["video_id"] + ".json")
        if path.exists():
            yield path, json.loads(path.read_text(encoding="utf8"))


def label(reviewer):
    for path, item in records():
        labels = item.setdefault("labels", {})
        if reviewer in labels:
            continue
        print(item["title"], "https://www.youtube.com/watch?v=" + item["video_id"])
        webbrowser.open(path.with_suffix(".jpg").as_uri())
        print(item["transcript"])
        choice = input("Clear misleading promise? 1 yes, 0 no, s skip, q quit > ").strip()
        if choice == "q":
            break
        if choice in ("0", "1"):
            labels[reviewer] = int(choice)
            save(path, item)


def majority(item):
    labels = list(item.get("labels", {}).values())
    if len(labels) != 3 or any(x not in (0, 1) for x in labels):
        return None
    return int(sum(labels) >= 2)


def features(limit):
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise SystemExit("Set OPENROUTER_API_KEY")
    for path, item in records():
        if limit <= 0:
            break
        if majority(item) is None or "answers" in item:
            continue
        limit -= 1
        answers = rubric_answers(item["title"], item["lang"], item["transcript"],
                                 path.with_suffix(".jpg").read_bytes(), key)
        if answers:
            item["answers"] = answers
            save(path, item)
        else:
            print("Incomplete response", path.stem)


def fit(rows):
    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import f1_score
    from sklearn.model_selection import StratifiedGroupKFold

    usable = [r for r in rows if majority(r) is not None and score(r.get("answers", {})) is not None]
    if not usable:
        raise ValueError("No reviewed examples with complete Gemini responses")
    x = np.array([[r["answers"][k] for k in NAMES] for r in usable])
    y = np.array([majority(r) for r in usable])
    groups = np.array([r["channel_id"] for r in usable])
    if any(len(set(groups[y == c])) < 5 for c in [0, 1]):
        raise ValueError("Need at least five channels per class for grouped evaluation")
    baseline = [score(r["answers"]) >= .5 for r in usable]
    model = LogisticRegression(C=0.31622776601683794, max_iter=2000)
    predictions = np.zeros_like(y)
    folds = StratifiedGroupKFold(5, shuffle=True, random_state=2026)
    for train, test in folds.split(x, y, groups):
        model.fit(x[train], y[train])
        predictions[test] = model.predict(x[test])
    model.fit(x, y)
    return dict(weights=dict(zip(NAMES, model.coef_[0].tolist())), intercept=float(model.intercept_[0]),
                n=len(y), channels=len(set(groups)), positives=int(y.sum()),
                macro_f1=f1_score(y, predictions, average="macro"),
                baseline_macro_f1=f1_score(y, baseline, average="macro"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", choices=["collect", "label", "features", "fit"])
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("--reviewer", choices=["1", "2", "3"])
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env")
    args = parser.parse_args()
    DATA.mkdir(exist_ok=True)
    if args.stage == "collect":
        collect(args.limit)
    elif args.stage == "label":
        if not args.reviewer:
            parser.error("Choose --reviewer 1, 2 or 3")
        label(args.reviewer)
    elif args.stage == "features":
        load_dotenv(args.env_file)
        features(args.limit)
    else:
        result = fit([item for _, item in records()])
        print(json.dumps(result, indent=2))
        save(ROOT / "english-candidate.json", result)
