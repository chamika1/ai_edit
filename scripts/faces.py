"""Sample a 30fps proxy and associate face detections over time."""
import json
import math
import sys

import cv2
from vision import model_path

video = cv2.VideoCapture(sys.argv[1])
video.set(cv2.CAP_PROP_POS_MSEC, int(sys.argv[2]) * 1000 / 30)
fps = video.get(cv2.CAP_PROP_FPS) or 30
end = int(sys.argv[3])
try:
    import mediapipe as mp
    detector = mp.tasks.vision.FaceDetector.create_from_options(mp.tasks.vision.FaceDetectorOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=model_path("face")),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        min_detection_confidence=0.55,
    ))
except (ImportError, OSError):
    detector = None
    cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
tracks = {}
output = []
counter = 0

for frame in range(int(sys.argv[2]), end, 6):
    if abs(fps - 30) > .01:
        video.set(cv2.CAP_PROP_POS_MSEC, frame * 1000 / 30)
    elif frame != int(sys.argv[2]):
        for _ in range(5):
            video.grab()
    ok, image = video.read()
    if not ok:
        break
    scale = min(640 / image.shape[1], 360 / image.shape[0])
    size = (round(image.shape[1] * scale), round(image.shape[0] * scale))
    resized = cv2.resize(image, size)
    x, y = (640 - size[0]) // 2, (360 - size[1]) // 2
    small = cv2.copyMakeBorder(resized, y, 360 - size[1] - y, x, 640 - size[0] - x, cv2.BORDER_CONSTANT)

    if detector is not None:
        rgb = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
        detections = detector.detect_for_video(rgb, frame * 1000 // 30).detections
        boxes = [(d.bounding_box.origin_x, d.bounding_box.origin_y, d.bounding_box.width, d.bounding_box.height)
                 for d in detections]
    else:
        gray = cv2.equalizeHist(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY))
        boxes = cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(22, 22))
    active = set()
    for x, y, w, h in boxes:
        center = ((x + w / 2) / 640, (y + h / 2) / 360)
        candidates = [(math.dist(center, point), key) for key, (seen, point) in tracks.items()
                      if frame - seen <= 36 and key not in active]
        distance, key = min(candidates, default=(1, -1))
        if distance > 0.13:
            counter += 1
            key = counter
        active.add(key)
        tracks[key] = (frame, center)
        width, height = min(1, w * 1.28 / 640), min(1, h * 1.28 / 360)
        output.append({
            "id": key, "frame": frame,
            "x": round(max(0, min(1 - width, center[0] - width / 2)), 4),
            "y": round(max(0, min(1 - height, center[1] - height / 2)), 4),
            "w": round(width, 4), "h": round(height, 4),
        })
video.release()
if detector is not None:
    detector.close()
print(json.dumps(output))
