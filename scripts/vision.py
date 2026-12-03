"""Retrieve the versioned MediaPipe models once in the editor's local cache."""
import os
from pathlib import Path
import tempfile
from urllib.request import urlopen

MODEL_URLS = {
    "face": "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
    "selfie": "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/1/selfie_segmenter_landscape.tflite",
}

def model_path(name):
    directory = Path(os.getenv("VISION_MODEL_DIR") or Path(os.getenv("HF_HOME", Path.home() / ".cache" / "ai-edit")) / "vision")
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{name}.tflite"
    if not path.is_file():
        with urlopen(MODEL_URLS[name], timeout=45) as response:
            data = response.read(8_000_000)
        if not 8 < len(data) < 8_000_000 or data[4:8] != b"TFL3":
            raise RuntimeError("Invalid MediaPipe model")
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as output:
            output.write(data)
        os.replace(output.name, path)
    return str(path)
