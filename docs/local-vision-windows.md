# Local vision model on Windows (decisions.md D44)

Optional. Runs an open-weight vision model on the laptop's own GPU through [Ollama](https://ollama.com), as a third
provider next to Gemini (the default) and Claude. Same prompt, same item list, same item-count estimate and the same
honesty labels; the photo never leaves the laptop and no key or network is needed once the model is downloaded.
Its accuracy on real lots is **unmeasured** until the comparison in §4 has been run, and even then it is a small sample.

Default model: `qwen3-vl:4b-instruct` (Qwen3-VL 4B, Apache-2.0, 3.3 GB download at Q4). Smaller fallback:
`qwen3-vl:2b-instruct` (1.9 GB). Use the `-instruct` tags: the plain `qwen3-vl:4b` tag is the "thinking" variant,
which writes long reasoning before the answer and is much slower. Sizes and tags checked on ollama.com on
22 Dec 2026; licence from the Hugging Face model cards (Qwen/Qwen3-VL-4B-Instruct, Qwen/Qwen3-VL-2B-Instruct).

All commands are for **Windows PowerShell**, run from the repo root unless a step says `cd`.

## 1. Check the GPU

```powershell
nvidia-smi
```

Note the memory in the top table (for example `4096MiB` on most RTX 3050 laptop GPUs, `6144MiB` on some) and the
driver version. Ollama needs NVIDIA driver 551.61 or newer; if yours is older, update it from the NVIDIA app first.

- 6 GB card: the 4B model fits on the GPU (about 4.3 GB in use on Sidh's RTX 3050). Don't use `qwen3-vl:4b-instruct-q8_0` there: at 5.8 GB it spilled to the CPU, took 33 s a photo and was no more accurate on the tuning photos.
- 4 GB card: try the 4B first; Ollama puts what doesn't fit on the CPU, which works but is slower. If one photo takes
  more than about 30 s, switch to the 2B (§2, last line).

## 2. Install Ollama and download the model

1. Download and run `OllamaSetup.exe` from https://ollama.com/download/windows (no admin rights needed). It starts a
   background server on `http://localhost:11434` and an icon in the system tray.
2. In a **new** PowerShell window:

```powershell
ollama --version                      # needs 0.12.7 or newer for Qwen3-VL
ollama pull qwen3-vl:4b-instruct      # 3.3 GB, one time
ollama run qwen3-vl:4b-instruct "Say hi in three words"   # loads the model once
ollama ps                             # PROCESSOR column: "100% GPU" is best; "40%/60% CPU/GPU" means it spilled to the CPU
```

For the smaller model instead: `ollama pull qwen3-vl:2b-instruct`, and use that name for `LOCAL_VISION_MODEL` below.

## 3. Point Chhanni at it

Add these lines to your `.env` (repo root). Gemini stays the default when this line is absent.

```
VISION_PROVIDER=local
# LOCAL_VISION_MODEL=qwen3-vl:4b-instruct
# OLLAMA_HOST=http://127.0.0.1:11434
```

Start the API as usual (`cd backend; npm run dev`, or `npm start` on stage). The dashboard's upload hint now says
"Uploads are read by a local open model on this machine (qwen3-vl:4b-instruct, via Ollama)". Check it end to end:

```powershell
cd backend
npm run demo:rehearse -- --check-upload
```

The upload step should pass with HTTP 400 ("does not look like a waste lot": the test image is one blank pixel)
or 201. A 503 says what is wrong: Ollama not running, model not pulled, out of memory, or too slow.

A local model gets 60 s per photo by default (the first photo after Ollama starts also loads the model);
`VISION_TIMEOUT_MS` in `.env` overrides it. To go back to Gemini, delete the `VISION_PROVIDER=local` line.

## 4. Compare with Gemini on the labelled photos (PR 17)

The 51 labelled photos, the tuning/held-out split and the harness live in draft PR 17 (branch
`claude/project-thread-aexf9x`); this borrows them without changing them. Run the **tuning set** with both models.
Leave the held-out set until PR 17's tuning rounds are finished, then run it once per model.

```powershell
git fetch origin
git checkout claude/project-thread-985dt6
git checkout origin/claude/project-thread-aexf9x -- backend/scripts/photo-scan-eval.js data/photo-scan-eval
audit-engine\.venv\Scripts\python.exe -m pip install pillow
audit-engine\.venv\Scripts\python.exe data/photo-scan-eval/fetch_images.py   # photos into data/photo-scan-eval/images
cd backend

# Local model (no spacing needed, no quota)
$env:VISION_PROVIDER = "local"; $env:EVAL_SPACING_MS = "0"
node --env-file-if-exists=../.env scripts/photo-scan-eval.js --set tuning --tag local-4b

# Gemini on the same photos (needs GEMINI_API_KEY in .env; about 2.5 min for 30 photos on the free tier)
$env:VISION_PROVIDER = "gemini"; Remove-Item Env:EVAL_SPACING_MS
node --env-file-if-exists=../.env scripts/photo-scan-eval.js --set tuning --tag gemini

Remove-Item Env:VISION_PROVIDER
```

Each run prints a summary table (band right, contaminated lot called clean, mean error in points, and the same per
photo type) and writes `data/photo-scan-eval/results/<tag>-tuning.json`. Send both summaries or both JSON files.
Also note the time per photo and the `ollama ps` line, since speed on stage matters as much as accuracy.

When done, put the borrowed files back out of git's way (they belong to PR 17; don't commit them here):

```powershell
cd ..
git reset -q -- backend/scripts/photo-scan-eval.js data/photo-scan-eval
```

What the numbers can and can't say: 30 tuning photos labelled by one person by eye, counting visible items, not
weighed lots. A difference of two or three photos between models is within noise at this size. Quote results only
with the sample size, and only from the held-out set once it has been run.

## Troubleshooting

| Message | Fix |
|---|---|
| "Could not reach the local vision model" | Ollama isn't running: open the Ollama app, or run `ollama serve` in its own window |
| "is not downloaded yet: run `ollama pull ...`" | Run that command; check the spelling of `LOCAL_VISION_MODEL` |
| "request failed (500: ... memory ...)" | Model too big for the card: close other GPU apps or use `qwen3-vl:2b-instruct` |
| "did not answer within 60 s" | First photo after a restart loads the model: try again; if it repeats, use the 2B or raise `VISION_TIMEOUT_MS` |
| "answer ran too long and was cut off" | The model got stuck repeating items; the answer is thrown away, not scored. Try the photo again or use a sample |
