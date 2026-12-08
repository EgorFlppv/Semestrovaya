from fastapi import FastAPI

from api import stream_router

app = FastAPI(title="Audio Stream Service")
app.include_router(stream_router)