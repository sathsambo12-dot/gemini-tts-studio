import asyncio
import base64
import json
import sys
import edge_tts
from edge_tts.exceptions import NoAudioReceived, WebSocketError


async def handle_voices():
    voices = await edge_tts.list_voices()
    result = []
    for v in voices:
        short_name = v.get("ShortName", "")
        locale = v.get("Locale", "")
        friendly = v.get("FriendlyName", short_name)
        gender = (v.get("Gender") or "").lower()
        clean_name = short_name
        if "Microsoft " in friendly and " Online" in friendly:
            clean_name = friendly.split("Microsoft ", 1)[1].split(" Online", 1)[0].strip()
        result.append(
            {
                "id": short_name,
                "display_name": f"{clean_name} ({locale})",
                "locale": locale,
                "gender": gender,
                "tone": locale,
                "type": "edge-neural",
            }
        )
    result.sort(key=lambda x: (0 if x["locale"] == "km-KH" else 1, x["locale"], x["display_name"]))
    print(json.dumps({"voices": result}, ensure_ascii=False))


async def synthesize_one_attempt(text: str, voice: str, rate: str, pitch: str) -> tuple[bytes, float]:
    comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
    audio_bytes = bytearray()
    last_end_sec = 0.0
    async for chunk in comm.stream():
        if chunk["type"] == "audio":
            audio_bytes.extend(chunk["data"])
        elif chunk["type"] == "WordBoundary":
            offset_sec = chunk.get("offset", 0) / 10_000_000
            dur_sec = chunk.get("duration", 0) / 10_000_000
            last_end_sec = max(last_end_sec, offset_sec + dur_sec)
    return bytes(audio_bytes), last_end_sec


async def synthesize_one(text: str, voice: str, rate: str, pitch: str) -> tuple[bytes, float]:
    last_err = None
    for attempt in range(3):
        try:
            audio, dur = await synthesize_one_attempt(text, voice, rate, pitch)
            if audio:
                return audio, dur
            last_err = RuntimeError("Edge TTS returned empty audio.")
        except (NoAudioReceived, WebSocketError, Exception) as exc:
            last_err = exc
            if attempt < 2:
                await asyncio.sleep(0.6 * (attempt + 1))
                continue
    raise last_err or RuntimeError("Edge TTS failed after 3 attempts.")


async def handle_tts(payload: dict):
    items = payload.get("items") or []
    if not items:
        raise ValueError("No text items provided for Edge TTS.")

    all_mp3 = bytearray()
    total_duration = 0.0

    for item in items:
        text = (item.get("text") or "").strip()
        if not text:
            continue
        voice = item.get("voice") or "km-KH-SreymomNeural"
        rate = item.get("rate") or "+0%"
        pitch = item.get("pitch") or "+0Hz"
        mp3_bytes, dur = await synthesize_one(text, voice, rate, pitch)
        all_mp3.extend(mp3_bytes)
        total_duration += dur

    if not all_mp3:
        raise RuntimeError("Edge TTS returned empty audio.")

    if total_duration <= 0:
        total_duration = round(len(all_mp3) / 6000.0, 2)
    else:
        total_duration = round(total_duration, 2)

    print(
        json.dumps(
            {
                "audioBase64": base64.b64encode(bytes(all_mp3)).decode("ascii"),
                "mimeType": "audio/mpeg",
                "durationSec": total_duration,
            }
        )
    )


async def main():
    if sys.platform == "win32":
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
        sys.stdin.reconfigure(encoding="utf-8")

    action = sys.argv[1] if len(sys.argv) > 1 else "voices"
    if action == "voices":
        await handle_voices()
    elif action == "tts":
        raw = sys.stdin.read()
        payload = json.loads(raw)
        await handle_tts(payload)
    else:
        raise ValueError(f"Unknown action: {action}")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        print(f"Edge TTS error: {exc}", file=sys.stderr)
        sys.exit(1)
