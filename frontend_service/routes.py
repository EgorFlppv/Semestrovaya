from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import HTMLResponse

from auth import get_current_user
from api_client import api_client

router = APIRouter()


@router.get("/", response_class=HTMLResponse)
def index(request: Request):
    from main import templates
    return templates.TemplateResponse(request, "index.html", {})


@router.post("/api/download")
async def start_download(request: Request, user=Depends(get_current_user)):
    body = await request.json()
    url = (body.get("url") or "").strip()
    if not url:
        raise HTTPException(400, "URL обязателен")
    token = request.headers.get("Authorization", "").replace("Bearer ", "")
    return await api_client.start_download(url, token)


@router.get("/api/tasks")
async def list_tasks(request: Request, user=Depends(get_current_user)):
    token = request.headers.get("Authorization", "").replace("Bearer ", "")
    return await api_client.get_tasks(token)


@router.get("/api/tracks")
async def list_tracks(request: Request, user=Depends(get_current_user)):
    token = request.headers.get("Authorization", "").replace("Bearer ", "")
    return await api_client.get_tracks(token)


@router.post("/api/changes/confirm")
async def confirm_changes(request: Request, user=Depends(get_current_user)):
    body = await request.json()
    token = request.headers.get("Authorization", "").replace("Bearer ", "")
    return await api_client.confirm_changes(body.get("changes", []), token)


@router.get("/mock/audio/{filename}")
async def mock_audio(filename: str):
    from api_client import get_mock_audio
    return Response(content=get_mock_audio(), media_type="audio/wav")