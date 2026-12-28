"""Records the caller with Edge TTS. Run it with: docker compose run --rm voces
Recordings that already exist are skipped, so it is safe to run again."""
import asyncio, json, os, sys, urllib.request
import edge_tts

APP = os.environ.get("APP_URL", "http://loteria:5070")
OUT = os.environ.get("VOICE_DIR", "/data/voice")


def lines():
    for n in range(20):
        try:
            with urllib.request.urlopen(APP + "/voice/lines.json", timeout=5) as r:
                return json.load(r)
        except OSError as e:
            if n == 19:
                sys.exit(f"Could not reach the app at {APP}: {e}")
            import time; time.sleep(1)


async def record(line, gate, stats, total):
    path = os.path.join(OUT, line["file"])
    if os.path.exists(path) and os.path.getsize(path) > 0:
        stats["kept"] += 1
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    async with gate:
        for attempt in range(4):
            try:
                await edge_tts.Communicate(line["text"], line["voice"]).save(path + ".part")
                if os.path.getsize(path + ".part") == 0:
                    raise RuntimeError("empty recording")
                os.replace(path + ".part", path)
                stats["new"] += 1
                if stats["new"] % 25 == 0:
                    print(f"{stats['new'] + stats['kept']} of {total}", flush=True)
                return
            except Exception as e:
                error = e
                await asyncio.sleep(2 * (attempt + 1))
        if os.path.exists(path + ".part"):
            os.remove(path + ".part")
        stats["failed"] += 1
        print(f"Failed: {line['text']} ({error})", flush=True)


async def main():
    todo = lines()
    stats = {"new": 0, "kept": 0, "failed": 0}
    print(f"{len(todo)} recordings to check", flush=True)
    gate = asyncio.Semaphore(4)
    await asyncio.gather(*(record(x, gate, stats, len(todo)) for x in todo))
    print(f"Done. New: {stats['new']}. Already there: {stats['kept']}. Failed: {stats['failed']}.")
    if stats["failed"]:
        sys.exit("Run it again to retry the ones that failed.")

asyncio.run(main())
