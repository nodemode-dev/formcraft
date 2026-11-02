from __future__ import annotations

SCHEMA = 1
GROUPS = ("image", "video", "audio", "mesh", "world", "utility")
KINDS = ("image", "video", "audio", "mesh", "splat")
PROVIDERS = ("fal", "worldlabs")
TIERS = ("current", "older")
MASK_EDITS = ("white", "black")
STRATEGIES = ("upgrade", "downgrade", "strict")
PAGES = ("image", "video", "audio", "object", "world", "angles", "remove-background", "remove-region", "upscale", "mesh-tools", "background-change", "rig", "character")
OPTION_TYPES = ("enum", "int", "number", "bool", "string")
PRICE_UNITS = ("image", "video", "second", "megapixel", "request", "minute", "1k-characters", "world", "mesh")
MULTIPLY_KEYS = ("count", "durationSec")

INPUTS = {
    "referenceImages": {"media": "image", "one": "reference image", "many": "reference images"},
    "startFrame": {"media": "image", "one": "start frame", "many": "start frames"},
    "endFrame": {"media": "image", "one": "end frame", "many": "end frames"},
    "sourceImage": {"media": "image", "one": "source image", "many": "source images"},
    "mask": {"media": "image", "one": "mask", "many": "masks"},
    "maskVideo": {"media": "video", "one": "mask video", "many": "mask videos"},
    "referenceVideos": {"media": "video", "one": "reference video", "many": "reference videos"},
    "sourceVideo": {"media": "video", "one": "source video", "many": "source videos"},
    "referenceAudios": {"media": "audio", "one": "reference audio clip", "many": "reference audio clips"},
    "sourceAudio": {"media": "audio", "one": "source audio clip", "many": "source audio clips"},
    "sourceMesh": {"media": "model", "one": "source 3D model", "many": "source 3D models"},
    "views": {"media": "image", "one": "extra view", "many": "extra views"},
    "panorama": {"media": "image", "one": "panorama", "many": "panoramas"},
}

MEDIA_WORDS = {"image": "an image", "video": "a video", "audio": "an audio clip", "model": "a 3D model", "splat": "a splat", "other": "another kind of file"}

OPTIONS = {
    "aspectRatio": "aspect ratio",
    "resolution": "resolution",
    "quality": "quality",
    "count": "number of results",
    "durationSec": "duration",
    "audio": "sound",
    "outputFormat": "output format",
    "background": "background",
    "seed": "seed",
    "negativePrompt": "negative prompt",
    "safetyTolerance": "safety level",
    "promptEnhance": "prompt enhancement",
    "style": "style",
    "lyrics": "lyrics",
    "instrumental": "instrumental",
    "bpm": "BPM",
    "musicalKey": "key",
    "voice": "voice",
    "speed": "speed",
    "volume": "volume",
    "pitch": "pitch",
    "sampleRate": "sample rate",
    "horizontalAngle": "horizontal angle",
    "verticalAngle": "vertical angle",
    "zoom": "zoom",
    "guidance": "guidance",
    "steps": "steps",
    "strength": "strength",
    "textured": "textures",
    "pbr": "PBR materials",
    "faceCount": "face count",
    "topology": "topology",
    "outputMeshFormat": "mesh format",
    "splatCount": "splat count",
    "cameraFixed": "fixed camera",
    "loop": "loop",
    "bitrate": "bitrate",
}


def normal_id(value) -> str:
    return str(value).strip().lower().replace(".", "-").replace("_", "-")
