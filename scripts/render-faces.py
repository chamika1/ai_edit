"""Apply interpolated face blur with feathered edges to a proxy clip."""
import bisect
import json
import sys

import cv2
import numpy as np
from vision import model_path

source, output, metadata = sys.argv[1:]
with open(metadata, encoding="utf-8") as file:
    settings = json.load(file)

start, end = settings["start"], settings["end"]
selected = settings.get("ids")
background = settings.get("background")
segmenter = None
alpha = None
if background:
    import mediapipe as mp
    segmenter = mp.tasks.vision.ImageSegmenter.create_from_options(mp.tasks.vision.ImageSegmenterOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=model_path("selfie")),
        running_mode=mp.tasks.vision.RunningMode.VIDEO, output_confidence_masks=True,
    ))
tracks = {}
for sample in settings["faces"]:
    if selected and sample["id"] not in selected:
        continue
    tracks.setdefault(sample["id"], []).append(sample)
for samples in tracks.values():
    samples.sort(key=lambda sample: sample["frame"])
indexed = [([sample["frame"] for sample in samples], samples) for samples in tracks.values()]

capture = cv2.VideoCapture(source)
capture.set(cv2.CAP_PROP_POS_FRAMES, start)
writer = cv2.VideoWriter(output, cv2.VideoWriter_fourcc(*"mp4v"), 30, (1280, 720))
if not writer.isOpened():
    raise RuntimeError("Failed to create face-effect video")

for frame in range(start, end):
    ok, image = capture.read()
    if not ok:
        break
    if segmenter is not None:
        if alpha is None or (frame - start) % 2 == 0:
            small = cv2.resize(image, (320, 180), interpolation=cv2.INTER_AREA)
            rgb = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
            mask = segmenter.segment_for_video(rgb, frame * 1000 // 30).confidence_masks[-1].numpy_view()
            updated = cv2.resize(np.clip((mask - .35) / .4, 0, 1), (1280, 720))[:, :, None]
            alpha = updated if alpha is None else updated * .82 + alpha * .18
        replacement = cv2.GaussianBlur(image, (0, 0), 15) if background == "blur" else 0
        image = np.round(image * alpha + replacement * (1 - alpha)).astype(np.uint8)
    for times, samples in indexed:
        index = bisect.bisect_right(times, frame)
        left = samples[max(0, index - 1)]
        right = samples[min(index, len(samples) - 1)]
        if min(abs(frame - left["frame"]), abs(frame - right["frame"])) > 9:
            continue
        span = right["frame"] - left["frame"]
        alpha = (frame - left["frame"]) / span if 0 < span <= 18 else 0
        alpha = min(1, max(0, alpha))
        if span > 18 and abs(frame - right["frame"]) < abs(frame - left["frame"]):
            left = right
        x, y, w, h = [left[k] + (right[k] - left[k]) * alpha for k in ("x", "y", "w", "h")]
        x0, x1 = max(0, round(x * 1280)), min(1280, round((x + w) * 1280))
        y0, y1 = max(0, round(y * 720)), min(720, round((y + h) * 720))
        area = image[y0:y1, x0:x1]
        if area.size == 0:
            continue
        width, height = x1 - x0, y1 - y0
        if settings["mode"] == "pixelate":
            low = cv2.resize(area, (max(1, width // 18), max(1, height // 18)), interpolation=cv2.INTER_AREA)
            effect = cv2.resize(low, (width, height), interpolation=cv2.INTER_NEAREST)
        else:
            effect = cv2.GaussianBlur(area, (0, 0), max(12, width / 6))
        mask = np.zeros((height, width), dtype=np.float32)
        cv2.ellipse(mask, (width // 2, height // 2), (round(width * .45), round(height * .45)), 0, 0, 360, 1, -1)
        mask = cv2.GaussianBlur(mask, (0, 0), max(1, min(width, height) * .045))[:, :, None]
        area[:] = np.round(area * (1 - mask) + effect * mask).astype(np.uint8)

if segmenter is not None:
    segmenter.close()
writer.release()
capture.release()
