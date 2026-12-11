import asyncio
import io
import math
import os
import random
import struct
import time
import wave
from typing import Dict, List, Optional, Any

import httpx

API_MODE = os.getenv("API_MODE", "mock")
BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:8000")

MOCK_DURATION = 12.0
_MOCK_SR = 22050
_MOCK_AUDIO: Optional[bytes] = None


def _generate_mock_wav(seconds: float = MOCK_DURATION) -> bytes:
    tones = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63]
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(_MOCK_SR)
        frames = bytearray()
        n = int(seconds * _MOCK_SR)
        for i in range(n):
            t = i / _MOCK_SR
            freq = tones[int(t // 2) % len(tones)]
            frames += struct.pack("<h", int(16000 * math.sin(2 * math.pi * freq * t)))
        w.writeframes(bytes(frames))
    return buf.getvalue()


def get_mock_audio() -> bytes:
    global _MOCK_AUDIO
    if _MOCK_AUDIO is None:
        _MOCK_AUDIO = _generate_mock_wav()
    return _MOCK_AUDIO


class BaseAPIClient:
    async def start_download(self, url: str, token: str) -> Dict[str, Any]:
        raise NotImplementedError

    async def get_tasks(self, token: str) -> List[Dict[str, Any]]:
        raise NotImplementedError

    async def get_tracks(self, token: str) -> List[Dict[str, Any]]:
        raise NotImplementedError

    async def update_track(self, track_id: str, payload: Dict[str, Any], token: str) -> Dict[str, Any]:
        raise NotImplementedError

    async def confirm_changes(self, changes: List[Dict[str, Any]], token: str) -> Dict[str, Any]:
        raise NotImplementedError


class MockAPIClient(BaseAPIClient):
    def __init__(self):
        self._tasks: Dict[str, Dict[str, Any]] = {}
        self._tracks: Dict[str, Dict[str, Any]] = {}
        self._counter = 0

    async def start_download(self, url: str, token: str) -> Dict[str, Any]:
        self._counter += 1
        task_id = f"task-{self._counter}"
        self._tasks[task_id] = {
            "id": task_id,
            "url": url,
            "status": "queued",
            "progress": 0,
            "created_at": time.time(),
            "_target": random.uniform(2.0, 5.0),
        }
        return {"task_id": task_id, "status": "queued"}

    async def get_tasks(self, token: str) -> List[Dict[str, Any]]:
        for t in self._tasks.values():
            if t["status"] in ("queued", "downloading"):
                elapsed = time.time() - t["created_at"]
                frac = min(1.0, elapsed / t["_target"])
                t["progress"] = int(frac * 100)
                t["status"] = "downloading" if frac < 1.0 else "completed"
                if t["status"] == "completed":
                    self._counter += 1
                    tid = f"track-{self._counter}"
                    name = url_to_name(t["url"])
                    self._tracks[tid] = {
                        "id": tid,
                        "name": name,
                        "tags": {
                            "title": name,
                            "artist": "Неизвестный исполнитель",
                            "album": "—",
                            "year": 2024,
                            "genre": "Pop",
                        },
                        "duration": MOCK_DURATION,
                        "start": 0.0,
                        "end": MOCK_DURATION,
                        "stream_url": f"/mock/audio/{tid}.wav",
                        "downloaded_at": time.time(),
                    }
        return [
            {"id": t["id"], "url": t["url"], "status": t["status"], "progress": t["progress"]}
            for t in self._tasks.values()
        ]

    async def get_tracks(self, token: str) -> List[Dict[str, Any]]:
        return list(self._tracks.values())

    async def update_track(self, track_id: str, payload: Dict[str, Any], token: str) -> Dict[str, Any]:
        if track_id not in self._tracks:
            raise KeyError(track_id)
        self._tracks[track_id].update(payload)
        return self._tracks[track_id]

    async def confirm_changes(self, changes: List[Dict[str, Any]], token: str) -> Dict[str, Any]:
        for ch in changes:
            await self.update_track(ch["track_id"], ch, token)
        return {"status": "ok", "applied": len(changes)}


class ProxyAPIClient(BaseAPIClient):
    async def _req(self, method: str, path: str, token: str, **kwargs):
        headers = kwargs.pop("headers", {})
        headers["Authorization"] = f"Bearer {token}"
        async with httpx.AsyncClient(timeout=60.0) as client:
            r = await client.request(method, f"{BACKEND_URL}{path}", headers=headers, **kwargs)
            r.raise_for_status()
            return r.json()

    async def start_download(self, url: str, token: str):
        return await self._req("POST", "/api/download", token, json={"url": url})

    async def get_tasks(self, token: str):
        return await self._req("GET", "/api/tasks", token)

    async def get_tracks(self, token: str):
        return await self._req("GET", "/api/tracks", token)

    async def update_track(self, track_id, payload, token):
        return await self._req("PATCH", f"/api/tracks/{track_id}", token, json=payload)

    async def confirm_changes(self, changes, token):
        return await self._req("POST", "/api/changes/confirm", token, json={"changes": changes})


def url_to_name(url: str) -> str:
    from urllib.parse import urlparse
    p = urlparse(url).path.strip("/").split("/")
    return p[-1] if p and p[-1] else "Без названия"


def get_api_client() -> BaseAPIClient:
    if API_MODE == "proxy":
        return ProxyAPIClient()
    return MockAPIClient()


api_client = get_api_client()