import base64
import gc
import io
import json
import os
import re
import sys
import time
import numpy as np
import soundfile as sf
import torch
import torchaudio

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
# Use physical cores (avoid HT contention) for faster CPU matmul
torch.set_num_threads(max(1, (os.cpu_count() or 4) // 2))


def _soundfile_load(uri, *args, **kwargs):
    data, sr = sf.read(uri, dtype="float32", always_2d=True)
    return torch.from_numpy(data.T.copy()), int(sr)


# Avoid torchaudio -> torchcodec FFmpeg shared-DLL errors on Windows
torchaudio.load = _soundfile_load

_MODEL = None
_MODEL_ID = "INGMUYLEANG/VoxPocket-v5"
_PROMPT_CACHE = {}


def get_model():
    global _MODEL
    if _MODEL is None:
        # Force native float32 AVX2 on CPU instead of emulated bfloat16 (~5x faster on Skylake CPU)
        import voxcpm.model.voxcpm as voxcpm_mod
        from voxcpm import VoxCPM

        voxcpm_mod.get_dtype = lambda *a, **k: torch.float32

        print(f"[VoxPocket] Loading {_MODEL_ID} in float32 on CPU...", file=sys.stderr, flush=True)
        t0 = time.time()
        try:
            _MODEL = VoxCPM.from_pretrained(
                hf_model_id=_MODEL_ID,
                load_denoiser=False,
                optimize=False,
                device="cpu",
                local_files_only=True,
            )
        except Exception:
            _MODEL = VoxCPM.from_pretrained(
                hf_model_id=_MODEL_ID,
                load_denoiser=False,
                optimize=False,
                device="cpu",
                local_files_only=False,
            )
        print(
            f"[VoxPocket] Loaded in {time.time() - t0:.1f}s (sr={_MODEL.tts_model.sample_rate})",
            file=sys.stderr,
            flush=True,
        )
    return _MODEL


def clean_khmer_text(text: str) -> str:
    # Remove invisible zero-width chars that add spurious UTF-8 byte tokens
    cleaned = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", text)
    return re.sub(r"\s+", " ", cleaned.replace("\n", " ")).strip()


def split_text_chunks(text: str, max_chars: int = 260) -> list[str]:
    """Split long Khmer/English text on full sentence boundaries without breaking syllables."""
    clean = clean_khmer_text(text)
    if len(clean) <= max_chars:
        return [clean] if clean else []

    raw_sentences = re.split(r"(?<=[។.!?])\s*", clean)
    chunks = []
    current = ""

    for sent in raw_sentences:
        sent = sent.strip()
        if not sent:
            continue
        if len(sent) > max_chars:
            if current:
                chunks.append(current)
                current = ""
            # Only split long single sentences on whitespace boundaries, never mid-word
            remaining = sent
            while len(remaining) > max_chars:
                cut = remaining.rfind(" ", 0, max_chars)
                if cut <= 0:
                    cut = remaining.find(" ", max_chars)
                if cut <= 0:
                    break
                part = remaining[:cut].strip()
                if part:
                    chunks.append(part)
                remaining = remaining[cut:].strip()
            if remaining:
                current = remaining
        elif not current:
            current = sent
        elif len(current) + 1 + len(sent) <= max_chars:
            current = f"{current} {sent}"
        else:
            chunks.append(current)
            current = sent

    if current:
        chunks.append(current)
    return chunks


def get_cached_prompt(model, prompt_wav, prompt_text):
    key = (prompt_wav, prompt_text, os.path.getmtime(prompt_wav))
    cached = _PROMPT_CACHE.get(key)
    if cached is not None:
        return cached
    cached = model.tts_model.build_prompt_cache(
        prompt_text=prompt_text,
        prompt_wav_path=prompt_wav,
    )
    _PROMPT_CACHE[key] = cached
    return cached


def synthesize_items(items):
    model = get_model()
    sr = int(model.tts_model.sample_rate)
    is_v2 = "VoxCPM2" in type(model.tts_model).__name__
    gap = np.zeros(int(sr * 0.16), dtype=np.float32)

    parts = []
    t0 = time.time()
    for item in items:
        raw_text = (item.get("text") or "").strip()
        if not raw_text:
            continue

        prompt_wav = item.get("prompt_wav_path") or None
        raw_prompt_text = (item.get("prompt_text") or "").strip()
        prompt_text = clean_khmer_text(raw_prompt_text) if raw_prompt_text else None
        cfg_value = float(item.get("cfg_value") or 2.0)
        steps = max(4, min(25, int(item.get("inference_timesteps") or 8)))

        if prompt_wav and not prompt_text and not is_v2:
            raise ValueError(
                "Please enter the matching transcript of your reference audio clip for VoxPocket-v5 voice cloning."
            )

        prompt_cache = (
            get_cached_prompt(model, prompt_wav, prompt_text)
            if (prompt_wav and not is_v2)
            else None
        )

        text_chunks = split_text_chunks(raw_text, max_chars=260)
        for chunk_text in text_chunks:
            if prompt_wav and not is_v2:
                wav_tensor, _, _ = model.tts_model.generate_with_prompt_cache(
                    target_text=chunk_text,
                    prompt_cache=prompt_cache,
                    cfg_value=cfg_value,
                    inference_timesteps=steps,
                    max_len=800,
                    retry_badcase=True,
                )
                wav_arr = wav_tensor.squeeze(0).cpu().numpy().astype(np.float32).reshape(-1)
                del wav_tensor
            else:
                kwargs = {
                    "text": chunk_text,
                    "cfg_value": cfg_value,
                    "inference_timesteps": steps,
                    "max_len": 800,
                }
                if prompt_wav:
                    kwargs["reference_wav_path"] = prompt_wav
                wav = model.generate(**kwargs)
                wav_arr = np.asarray(wav, dtype=np.float32).reshape(-1)

            if parts:
                parts.append(gap)
            parts.append(wav_arr)
            gc.collect()

    if not parts:
        raise ValueError("No non-empty text items to synthesize.")

    full_wav = np.concatenate(parts) if len(parts) > 1 else parts[0]
    buf = io.BytesIO()
    sf.write(buf, full_wav, sr, format="WAV", subtype="PCM_16")
    wav_bytes = buf.getvalue()

    return {
        "wavBase64": base64.b64encode(wav_bytes).decode("ascii"),
        "mimeType": "audio/wav",
        "sampleRate": sr,
        "durationSec": round(len(full_wav) / sr, 2),
        "elapsedSec": round(time.time() - t0, 2),
    }


def main():
    if sys.platform == "win32":
        sys.stdin.reconfigure(encoding="utf-8")
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            action = req.get("action")
            if action == "warmup":
                get_model()
                resp = {"id": req_id, "ok": True, "ready": True}
            elif action == "tts":
                result = synthesize_items(req.get("items") or [])
                resp = {"id": req_id, "ok": True, **result}
            else:
                raise ValueError(f"Unknown action: {action}")
        except Exception as exc:
            msg = str(exc)
            if "DefaultCPUAllocator: not enough memory" in msg:
                msg = (
                    "Not enough free RAM on your PC for this request. "
                    "Try closing heavy browser tabs or using shorter text / fewer steps."
                )
            resp = {"id": req_id, "ok": False, "error": msg}

        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
