from pathlib import Path
from fastapi import APIRouter, Depends, Form, HTTPException, Request, status
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

from services import download_track_from_url

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "templates"
templates = Jinja2Templates(directory=str(TEMPLATES_DIR))

router = APIRouter()


class DownloadRequest(BaseModel):
    url: str


@router.get("/", response_class=HTMLResponse)
def index_page(request: Request):
    return templates.TemplateResponse(request, "index.html")    


@router.post("/api/download")
async def api_download(
    payload: DownloadRequest,
):
    try:
        result = await download_track_from_url(payload.url)
        return {
            "status": "ok",
            "message": f"Скачал успешно: {result['filename']}",
            "data": result,
        }
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Ошибка при скачивании: {exc}",
        )


@router.post("/download-form", response_class=HTMLResponse)
async def form_download(request: Request, url: str = Form(...)):
    try:
        result = await download_track_from_url(url)
        return templates.TemplateResponse(
            "index.html",
            {
                "request": request,
                "url": url,
                "success_message": f"Скачал успешно! Файл сохранён как {result['filename']}",
            },
        )
    except Exception as exc:
        return templates.TemplateResponse(
            "index.html",
            {
                "request": request,
                "url": url,
                "error_message": str(exc),
            },
        )