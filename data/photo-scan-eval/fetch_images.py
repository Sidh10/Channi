"""Re-download the photo-scan test photos listed in labels.csv into images/ (decisions.md D43).

The photos are not in the repo (per-image rights are unclear for the Hugging Face set), so this
script fetches them from their sources and resizes them the same way as for the recorded runs
(longest side 1024 px, JPEG quality 88). Needs Pillow: pip install pillow.

    python data/photo-scan-eval/fetch_images.py            # fetch any missing photos
Wikimedia rate-limits shared and cloud IPs hard; a home connection is fine.
"""
import csv
import io
import json
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
UA = "ChhanniPhotoScanEval/0.1 (hackathon accuracy test)"
HF_ROWS = "https://datasets-server.huggingface.co/rows?dataset={ds}&config=default&split={split}&offset={row}&length=1"


def get(url):
    for _ in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(int(e.headers.get("retry-after") or 30) + 5)
    raise RuntimeError(f"gave up on {url}")


def main():
    out = HERE / "images"
    out.mkdir(exist_ok=True)
    lines = [l for l in (HERE / "labels.csv").read_text(encoding="utf-8").splitlines() if not l.startswith("#")]
    for row in csv.DictReader(lines):
        dest = out / row["file"]
        if dest.exists():
            continue
        if row["source"].startswith("hf:"):
            ds = row["source"][3:]
            split, n = row["source_ref"].split(":")
            meta = json.loads(get(HF_ROWS.format(ds=urllib.parse.quote(ds), split=split, row=n)))
            img = next(v for v in meta["rows"][0]["row"].values() if isinstance(v, dict) and "src" in v)
            data = get(img["src"])
        else:
            data = get(row["source_ref"])
        im = Image.open(io.BytesIO(data)).convert("RGB")
        im.thumbnail((1024, 1024))
        im.save(dest, quality=88)
        print("fetched", row["file"])


if __name__ == "__main__":
    main()
