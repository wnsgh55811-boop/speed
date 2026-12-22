"""Refine subtitle starts with syllable-level Korean forced alignment (CTC). Run after align_lines.py.
usage: $REELKIT_HOME/venv/bin/python -I refine_align.py <chunks.json> <audio>     (rewrites chunks.json)
Whisper word times run 0.1-0.6 s early inside phrases / after pauses; this fixes that.
Prints old -> new start per line. Needs torch + transformers (setup.sh). Best for audio up to a few minutes."""
import sys, json, re, subprocess
import numpy as np, torch
from transformers import Wav2Vec2ForCTC
from huggingface_hub import hf_hub_download
M = "kresnik/wav2vec2-large-xlsr-korean"
LEAD = 0.05  # CTC emits a syllable slightly after its acoustic onset
cp, audio = sys.argv[1:3]
J = json.load(open(cp)); C = J["chunks"]
vocab = json.load(open(hf_hub_download(M, "vocab.json")))
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", audio, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
a = np.frombuffer(raw, np.int16).astype(np.float32) / 32768; dur = len(a) / 16000
a = (a - a.mean()) / a.std()
m = Wav2Vec2ForCTC.from_pretrained(M).eval()
parts, win, sr = [], 30 * 16000, 16000
for i in range(0, len(a), win):  # 30 s windows with 2 s context on each side
    l, r = max(0, i - 2 * sr), min(len(a), i + win + 2 * sr)
    with torch.no_grad(): p = m(torch.tensor(a[l:r])[None]).logits[0].log_softmax(-1).numpy()
    parts.append(p[(i - l) // 320:(min(i + win, len(a)) - l) // 320])
lp = np.concatenate(parts); T = len(lp); step = 0.02; blank = m.config.pad_token_id
tok, own = [], []
for i, c in enumerate(C):
    for ch in re.findall(r"[가-힣]", c["t"]):
        if ch in vocab: tok.append(vocab[ch]); own.append(i)
S = np.array([blank] + [x for t in tok for x in (t, blank)]); N = len(S)
skip = np.zeros(N, bool); skip[2:] = (S[2:] != blank) & (S[2:] != S[:-2])
D = np.full(N, -1e9); D[0], D[1] = lp[0, S[0]], lp[0, S[1]]; B = np.zeros((T, N), np.int8)
for t in range(1, T):
    p1 = np.r_[-1e9, D[:-1]]; p2 = np.where(skip, np.r_[-1e9, -1e9, D[:-2]], -1e9)
    X = np.stack([D, p1, p2]); B[t] = X.argmax(0); D = X.max(0) + lp[t, S]
j = N - 1 if D[-1] > D[-2] else N - 2; first, last = {}, {}
for t in range(T - 1, -1, -1):
    if j % 2: first[j // 2] = t; last.setdefault(j // 2, t)
    j -= int(B[t, j])
for i, c in enumerate(C):
    k = [q for q, o in enumerate(own) if o == i]
    old = c["s"]
    if k: c["s"] = round(max(first[k[0]] * step - LEAD, 0), 3); c["e"] = round((last[k[-1]] + 1) * step, 3)
    print(f"{old:7.2f} -> {c['s']:7.2f}  {c['t']}")
for c, n in zip(C, C[1:]): c["e"] = n["s"] if n["s"] - c["e"] < 0.6 else round(c["e"] + 0.2, 3)
C[0]["s"] = 0.0; C[-1]["e"] = J["dur"]
assert all(x["s"] < y["s"] for x, y in zip(C, C[1:])), "line order broken - check script vs audio"
json.dump(J, open(cp, "w"), ensure_ascii=False)
