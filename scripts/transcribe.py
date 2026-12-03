"""Stream 90-second PCM windows into Whisper with source-relative word timestamps."""
import json
import os
import subprocess
import sys

os.environ.setdefault("OMP_NUM_THREADS", "2")
os.environ["OPENBLAS_NUM_THREADS"] = "1"

import numpy as np
from faster_whisper import WhisperModel

media, requested_language, model, prompt = sys.argv[1:]
rate = 16000
window = 90 * rate * 2
overlap = 2 * rate * 2
language = None if requested_language == "auto" else requested_language
resolved_language = language
whisper = WhisperModel(
    model,
    device=os.getenv("WHISPER_DEVICE", "cpu"),
    compute_type=os.getenv("WHISPER_COMPUTE", "int8"),
    cpu_threads=2,
)
words = []
cursor = 0
previous = b""

with subprocess.Popen(
    ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist",
     "file,pipe", "-i", media, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", str(rate),
     "-f", "s16le", "pipe:1"],
    stdout=subprocess.PIPE,
) as ffmpeg:
    while block := ffmpeg.stdout.read(window):
        data = np.frombuffer(previous + block, dtype=np.int16).astype(np.float32) / 32768
        first = (cursor - len(previous)) / (2 * rate)
        boundary = cursor / (2 * rate) - (1 if previous else 0)
        cursor += len(block)
        previous = block[-overlap:]
        end = cursor / (2 * rate) - (1 if len(block) == window else 0)
        if not len(data) or np.max(np.abs(data)) < 0.004:
            continue
        segments, info = whisper.transcribe(
            data, language=resolved_language, initial_prompt=prompt or None,
            word_timestamps=True, vad_filter=True, condition_on_previous_text=False,
            beam_size=1, best_of=1, temperature=0, repetition_penalty=1.12, no_repeat_ngram_size=5,
        )
        found = []
        for segment in segments:
            for word in segment.words or []:
                center = first + (word.start + word.end) / 2
                if 0 < len(word.word.strip()) <= 80 and boundary <= center < end:
                    found.append({"text": word.word.strip(), "start": first + word.start, "end": first + word.end})
        if found and resolved_language is None:
            resolved_language = info.language
        words.extend(found)
    if ffmpeg.wait() != 0:
        raise RuntimeError("FFmpeg could not decode audio")

print(json.dumps({"language": resolved_language or "und", "words": words}, ensure_ascii=False))
