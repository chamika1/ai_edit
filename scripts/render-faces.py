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
subject_mask = None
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

cv2.setNumThreads(2)
capture = cv2.VideoCapture(source)
capture.set(cv2.CAP_PROP_POS_FRAMES, start)
source_width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
source_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
if not source_width or not source_height:
    raise RuntimeError("Could not read video dimensions")
# Face samples are normalized to the centered 640×360 analysis canvas.
scan_scale = min(640 / source_width, 360 / source_height)
scan_width, scan_height = round(source_width * scan_scale), round(source_height * scan_scale)
scan_x, scan_y = (640 - scan_width) // 2, (360 - scan_height) // 2
mask_scale = min(320 / source_width, 320 / source_height)
mask_size = (max(1, round(source_width * mask_scale)), max(1, round(source_height * mask_scale)))
writer = cv2.VideoWriter(output, cv2.VideoWriter_fourcc(*"mp4v"), 30, (source_width, source_height))
if not writer.isOpened():
    raise RuntimeError("Failed to create face-effect video")

written = 0
for frame in range(start, end):
    ok, image = capture.read()
    if not ok:
        break
    if segmenter is not None:
        if subject_mask is None or (frame - start) % 2 == 0:
            small = cv2.resize(image, mask_size, interpolation=cv2.INTER_AREA)
            rgb = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
            segmentation = segmenter.segment_for_video(rgb, frame * 1000 // 30)
            mask = segmentation.confidence_masks[-1].numpy_view()
            updated = cv2.resize(np.clip((mask - .35) / .4, 0, 1), (source_width, source_height))[:, :, None]
            subject_mask = updated if subject_mask is None else updated * .82 + subject_mask * .18
        replacement = cv2.GaussianBlur(image, (0, 0), 15) if background == "blur" else 0
        image = np.round(image * subject_mask + replacement * (1 - subject_mask)).astype(np.uint8)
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
        x0 = max(0, round((x * 640 - scan_x) * source_width / max(1, scan_width)))
        x1 = min(source_width, round(((x + w) * 640 - scan_x) * source_width / max(1, scan_width)))
        y0 = max(0, round((y * 360 - scan_y) * source_height / max(1, scan_height)))
        y1 = min(source_height, round(((y + h) * 360 - scan_y) * source_height / max(1, scan_height)))
        if x1 <= x0 or y1 <= y0:
            continue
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
    writer.write(image)
    written += 1

if segmenter is not None:
    segmenter.close()
writer.release()
capture.release()
if written != end - start:
    raise RuntimeError(f"Processed {written} video frames, expected {end - start}")
