from fastapi import APIRouter
from fastapi.responses import PlainTextResponse

from app.core import config
from app.core.errors import ApiError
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


NOTICES_CAP = 16 * 1024 * 1024


@router.get("/notices", response_class=PlainTextResponse)
def notices():
    try:
        with open(config.notices_path(), "r", encoding="utf-8") as handle:
            text = handle.read(NOTICES_CAP + 1)
    except OSError:
        raise ApiError(404, "no_notices", "The third-party notices are not in this build.") from None
    if len(text) > NOTICES_CAP:
        raise ApiError(500, "notices_too_large", "The third-party notices file is larger than expected.")
    return PlainTextResponse(text, headers={"Cache-Control": "no-store"})
