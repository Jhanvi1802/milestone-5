"""Collect public Google Play reviews for Groww for the last N weeks.

Usage:  python tools/collect_reviews.py [weeks=12]
Writes: data/reviews.csv  and  data/corpus.js  (substantive reviews, >= 60 chars)
Reviewer names are dropped; rows carry a stable pseudonymous author_ref only.
"""
import csv, hashlib, json, sys, datetime as dt
from google_play_scraper import reviews, Sort

APP = "com.nextbillion.groww"
weeks = int(sys.argv[1]) if len(sys.argv) > 1 else 12
today = dt.date.today()
start = today - dt.timedelta(weeks=weeks)
print(f"collecting {start} .. {today}")

rows, seen, token = [], set(), None
while True:
    batch, token = reviews(APP, lang="en", country="in", sort=Sort.NEWEST, count=200, continuation_token=token)
    if not batch: break
    stop = False
    for r in batch:
        d = r["at"].date()
        if d < start: stop = True; continue
        if r["reviewId"] in seen: continue
        seen.add(r["reviewId"])
        text = (r["content"] or "").replace("\r", " ").replace("\n", " ").strip()
        rows.append({
            "review_id": r["reviewId"][:18], "date": d.isoformat(), "rating": r["score"],
            "thumbs_up": r["thumbsUpCount"], "app_version": r.get("reviewCreatedVersion") or "",
            "chars": len(text), "substantive": "yes" if len(text) >= 60 else "no",
            "author_ref": "u" + hashlib.sha1((r.get("userName") or "").encode()).hexdigest()[:10],
            "text": text})
    print(len(rows), batch[-1]["at"].date(), flush=True)
    if stop or token is None: break

rows.sort(key=lambda r: (r["date"], r["review_id"]))
with open("data/reviews.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
sub = [r for r in rows if r["substantive"] == "yes"]
js = [{"i": r["review_id"], "d": r["date"], "r": r["rating"], "u": r["thumbs_up"], "t": r["text"]} for r in sub]
with open("data/corpus.js", "w", encoding="utf-8") as f:
    f.write(f"/* Real Google Play reviews for Groww ({APP}).\n   Collected {today}. Substantive subset (>=60 chars) of {len(rows)} total reviews\n"
            f"   spanning {rows[0]['date']} to {rows[-1]['date']}. Full set: data/reviews.csv\n"
            "   Reviewer names are not carried; rows are keyed by review id. */\n")
    f.write("var REVIEWS = " + json.dumps(js, ensure_ascii=False) + ";\n")
    meta = {"app": "Groww", "package": APP, "source": "Google Play Store public reviews",
            "collected": today.isoformat(), "window_start": rows[0]["date"], "window_end": rows[-1]["date"],
            "total_reviews": len(rows), "substantive": len(sub), "min_chars": 60,
            "ratings": {str(k): sum(1 for r in rows if r["rating"] == k) for k in range(1, 6)}}
    f.write("var CORPUS_META = " + json.dumps(meta) + ";\n")
    f.write("if (typeof module !== 'undefined' && module.exports) module.exports = { REVIEWS: REVIEWS, CORPUS_META: CORPUS_META };\n")
print("done", len(rows), "reviews;", len(sub), "substantive;", rows[0]["date"], "->", rows[-1]["date"])
