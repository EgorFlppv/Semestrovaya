from fastapi import APIRouter, HTTPException, status
from fastapi.responses import StreamingResponse

from services import get_track_path, stream_file_chunks

router = APIRouter()


@router.get("/health", status_code=status.HTTP_200_OK)
def healthcheck():
    return {"status": "ok"}


@router.get("/api/listen/{track_id}")
def listen_track(track_id: str):
    try:
        file_path = get_track_path(track_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))

    return StreamingResponse(
        stream_file_chunks(file_path),
        media_type="audio/mpeg",
    )