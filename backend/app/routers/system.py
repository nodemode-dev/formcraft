from fastapi import APIRouter

from app.core import config
from app.services import encoders, ffmpeg_fetch, secrets

router = APIRouter()


@router.get("/health")
async def health():
    return {"ok": True, "version": config.VERSION}


@router.get("/capabilities")
def capabilities():
    keys = secrets.status()
    return {
        "version": config.VERSION,
        "platform": config.platform_name(),
        "dataDir": str(config.data_dir()),
        "dataDirSource": config.data_dir_source(),
        "keyStore": keys["store"],
        "providers": {name: {"configured": keys[name]["set"]} for name in secrets.PROVIDERS},
        "ffmpeg": ffmpeg_fetch.status(),
        "videoEncode": encoders.capability(),
    }
