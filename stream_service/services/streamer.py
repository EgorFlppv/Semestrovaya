from pathlib import Path
import re

TRACKS_DIR = Path(__file__).resolve().parent.parent / "tracks"
SAFE_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]+$")


def get_track_path(track_id: str) -> Path:
    if not SAFE_ID_PATTERN.match(track_id):
        raise ValueError("Invalid track id")

    TRACKS_DIR.mkdir(parents=True, exist_ok=True)
    file_path = (TRACKS_DIR / f"{track_id}.mp3").resolve()

    if file_path.parent != TRACKS_DIR.resolve() or not file_path.is_file():
        raise FileNotFoundError("Track not found")

    return file_path


def stream_file_chunks(file_path: Path, chunk_size: int = 65536):
    with file_path.open("rb") as f:
        while chunk := f.read(chunk_size):
            yield chunk