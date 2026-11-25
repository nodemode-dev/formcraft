import struct

import pytest

from app.services import mediatypes as mt


def _box(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I4s", 8 + len(body), kind) + body


def _mvhd(scale: int, length: int, version: int = 0) -> bytes:
    if version == 1:
        body = bytes([1, 0, 0, 0]) + b"\x00" * 16 + struct.pack(">IQ", scale, length) + b"\x00" * 80
    else:
        body = bytes([0, 0, 0, 0]) + b"\x00" * 8 + struct.pack(">II", scale, length) + b"\x00" * 80
    return _box(b"mvhd", body)


def _tkhd(width: int, height: int) -> bytes:
    body = b"\x00" * 76 + struct.pack(">II", width << 16, height << 16)
    return _box(b"tkhd", body)


def _mp4(scale=1000, length=2500, width=640, height=360, version=0) -> bytes:
    moov = _box(b"moov", _mvhd(scale, length, version) + _box(b"trak", _tkhd(width, height)))
    return _box(b"ftyp", b"isom\x00\x00\x02\x00isom") + _box(b"free", b"\x00" * 10) + moov


def _wav(rate: int, channels: int, bits: int, frames: int, extra: bytes = b"") -> bytes:
    block = channels * bits // 8
    fmt = struct.pack("<HHIIHH", 1, channels, rate, rate * block, block, bits)
    data = b"\x00" * (frames * block)
    body = b"WAVE" + extra + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", len(data)) + data
    return b"RIFF" + struct.pack("<I", len(body)) + body


def _flac(rate: int, samples: int) -> bytes:
    info = bytearray(34)
    info[10] = (rate >> 12) & 0xFF
    info[11] = (rate >> 4) & 0xFF
    info[12] = ((rate & 0x0F) << 4) | 0x02
    info[13] = 0x70 | ((samples >> 32) & 0x0F)
    info[14:18] = (samples & 0xFFFFFFFF).to_bytes(4, "big")
    return b"fLaC" + bytes([0x80, 0, 0, 34]) + bytes(info)


@pytest.mark.parametrize(
    ("head", "kind", "ext"),
    [
        (b"\x89PNG\r\n\x1a\n" + b"\x00" * 20, "image", "png"),
        (b"\xff\xd8\xff\xe0" + b"\x00" * 20, "image", "jpg"),
        (b"GIF89a" + b"\x00" * 10, "image", "gif"),
        (b"GIF87a" + b"\x00" * 10, "image", "gif"),
        (b"RIFF\x00\x00\x00\x00WEBPVP8 ", "image", "webp"),
        (b"RIFF\x00\x00\x00\x00WAVEfmt ", "audio", "wav"),
        (b"RIFF\x00\x00\x00\x00AVI LIST", "video", "avi"),
        (b"BM" + b"\x00" * 12 + struct.pack("<I", 40) + b"\x00" * 8, "image", "bmp"),
        (b"II*\x00" + b"\x00" * 8, "image", "tiff"),
        (b"MM\x00*" + b"\x00" * 8, "image", "tiff"),
        (b"\x00\x00\x01\x00\x01\x00" + b"\x00" * 10, "image", "ico"),
        (b"\x00\x00\x00\x18ftypisom\x00\x00\x00\x00", "video", "mp4"),
        (b"\x00\x00\x00\x18ftypqt  \x00\x00\x00\x00", "video", "mov"),
        (b"\x00\x00\x00\x18ftyp3gp4\x00\x00\x00\x00", "video", "3gp"),
        (b"\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00", "audio", "m4a"),
        (b"\x00\x00\x00\x18ftypavif\x00\x00\x00\x00", "image", "avif"),
        (b"\x00\x00\x00\x18ftypheic\x00\x00\x00\x00", "image", "heic"),
        (b"\x1a\x45\xdf\xa3\x00\x00webm", "video", "webm"),
        (b"\x1a\x45\xdf\xa3\x00\x00matroska", "video", "mkv"),
        (b"OggS\x00\x02" + b"\x00" * 20 + b"\x01vorbis", "audio", "ogg"),
        (b"OggS\x00\x02" + b"\x00" * 20 + b"\x80theora", "video", "ogv"),
        (b"fLaC\x00\x00\x00\x22", "audio", "flac"),
        (b"ID3\x04\x00\x00", "audio", "mp3"),
        (b"FORM\x00\x00\x00\x00AIFF", "audio", "aiff"),
        (b"FORM\x00\x00\x00\x00AIFC", "audio", "aiff"),
        (b"#!AMR\n", "audio", "amr"),
        (b"FLV\x01\x05", "video", "flv"),
        (b"\x30\x26\xb2\x75\x8e\x66", "video", "wmv"),
        (b"\x00\x00\x01\xba\x44", "video", "mpg"),
        (b"glTF\x02\x00\x00\x00", "model", "glb"),
        (b"Kaydara FBX Binary  \x00", "model", "fbx"),
        (b"; FBX 7.4.0 project file\n", "model", "fbx"),
        (b"PXR-USDC\x00", "model", "usd"),
        (b"#usda 1.0\n", "model", "usda"),
        (b"  solid cube\n facet normal 0 0 1\n", "model", "stl"),
        (b"<?xml?><COLLADA xmlns=''>", "model", "dae"),
        (b'{ "asset": { "version": "2.0" } }', "model", "gltf"),
        (b"\xff\xfb\x90\x00" + b"\x00" * 8, "audio", "mp3"),
        (b"\xff\xf1\x50\x80" + b"\x00" * 8, "audio", "aac"),
    ],
)
def test_detect_recognises_content_by_its_signature(head, kind, ext):
    found = mt.detect(head, "whatever.bin", len(head))
    assert (found.kind, found.ext) == (kind, ext)
    assert found.mime == mt.MIMES[ext]


def test_signature_wins_over_a_misleading_extension():
    found = mt.detect(b"\x89PNG\r\n\x1a\n\x00", "photo.exe", 9)
    assert (found.kind, found.ext) == ("image", "png")


def test_unknown_bytes_keep_a_clean_extension_and_are_other():
    found = mt.detect(b"\x00\x01\x02\x03", "notes.XYZ", 4)
    assert found == mt.Detected("other", "xyz", "application/octet-stream")


def test_unknown_bytes_with_a_strange_extension_become_bin():
    assert mt.detect(b"\x00\x01", "a.toolongextension", 2).ext == "bin"
    assert mt.detect(b"\x00\x01", "a.b-c", 2).ext == "bin"
    assert mt.detect(b"", "noext", 0).ext == "bin"


def test_bmp_needs_a_known_header_size():
    assert mt.detect(b"BM" + b"\x00" * 12 + struct.pack("<I", 41) + b"\x00" * 8, "a", 26).kind == "other"


def test_ico_needs_a_sane_image_count():
    assert mt.detect(b"\x00\x00\x01\x00\x00\x00", "a", 6).kind == "other"


def test_ply_with_gaussian_properties_is_a_splat():
    head = b"ply\nformat binary_little_endian 1.0\nproperty float f_dc_0\nend_header\n"
    assert mt.detect(head, "x.ply", len(head)) == mt.Detected("splat", "ply", "application/octet-stream")


def test_ply_with_opacity_scale_and_rotation_is_a_splat():
    head = b"ply\nproperty float opacity\nproperty float scale_0\nproperty float rot_0\nend_header\n"
    assert mt.detect(head, "x.ply", len(head)).kind == "splat"


def test_plain_ply_is_a_model():
    head = b"ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nend_header\n"
    assert mt.detect(head, "x.ply", len(head)).kind == "model"


def test_gaussian_names_after_the_header_do_not_make_a_splat():
    head = b"ply\nproperty float x\nend_header\nf_dc_0"
    assert mt.detect(head, "x.ply", len(head)).kind == "model"


def test_zip_and_gzip_containers_depend_on_the_extension():
    assert mt.detect(b"PK\x03\x04rest", "scene.usdz", 8).ext == "usdz"
    assert mt.detect(b"PK\x03\x04rest", "scene.sog", 8).kind == "splat"
    assert mt.detect(b"PK\x03\x04rest", "scene.zip", 8).kind == "other"
    assert mt.detect(b"\x1f\x8brest", "a.spz", 6).kind == "splat"
    assert mt.detect(b"\x1f\x8brest", "a.gz", 6).kind == "other"


def test_raw_splat_needs_a_size_that_is_a_multiple_of_32():
    assert mt.detect(b"\x01" * 64, "a.splat", 64).kind == "splat"
    assert mt.detect(b"\x01" * 64, "a.splat", 65).kind == "other"
    assert mt.detect(b"", "a.splat", 0).kind == "other"


def test_ksplat_is_trusted_by_extension():
    assert mt.detect(b"\x01\x02", "a.ksplat", 2).kind == "splat"


def test_binary_stl_needs_a_size_matching_its_triangle_count():
    head = b"\x00" * 80 + struct.pack("<I", 2) + b"\x00" * 100
    assert mt.detect(head, "part.stl", 84 + 100).ext == "stl"
    assert mt.detect(head, "part.stl", 84 + 101).kind == "other"


def test_text_obj_is_a_model_but_binary_obj_is_not():
    text = b"# cube\nmtllib cube.mtl\nv 0 0 0\nv 1 0 0\nf 1 2 3\n"
    assert mt.detect(text, "cube.obj", len(text)).ext == "obj"
    assert mt.detect(b"v 0 0 0\x00\x00\x00", "cube.obj", 10).kind == "other"
    assert mt.detect(text, "cube.txt", len(text)).kind == "other"


def test_mpeg_frame_sync_with_reserved_fields_is_not_audio():
    assert mt.detect(b"\xff\xe9\x90\x00", "a", 4).kind == "other"
    assert mt.detect(b"\xff\xfb\xf0\x00", "a", 4).kind == "other"


def test_library_extension_maps_other_to_bin():
    assert mt.library_extension(mt.Detected("other", "xyz", "application/octet-stream")) == "bin"
    assert mt.library_extension(mt.Detected("image", "png", "image/png")) == "png"


def test_iso_info_reads_duration_and_track_size(tmp_path):
    path = tmp_path / "clip.mp4"
    path.write_bytes(_mp4(1000, 2500, 1920, 1080))
    assert mt.iso_info(path) == (2.5, 1920, 1080)


def test_iso_info_reads_version_one_movie_headers(tmp_path):
    path = tmp_path / "clip.mp4"
    path.write_bytes(_mp4(600, 1800, 320, 240, version=1))
    assert mt.iso_info(path)[0] == 3.0


def test_iso_info_without_a_movie_box_is_empty(tmp_path):
    path = tmp_path / "clip.mp4"
    path.write_bytes(_box(b"ftyp", b"isom\x00\x00\x00\x00") + _box(b"mdat", b"\x00" * 32))
    assert mt.iso_info(path) == (None, None, None)


def test_iso_info_stops_at_a_box_that_overruns_the_file(tmp_path):
    path = tmp_path / "clip.mp4"
    path.write_bytes(_box(b"ftyp", b"isom") + struct.pack(">I4s", 10_000, b"moov") + b"\x00" * 16)
    assert mt.iso_info(path) == (None, None, None)


def test_iso_info_ignores_a_zero_timescale_and_zero_track_size(tmp_path):
    path = tmp_path / "clip.mp4"
    path.write_bytes(_mp4(0, 2500, 0, 0))
    assert mt.iso_info(path) == (None, None, None)


def test_iso_info_of_a_missing_file_is_empty(tmp_path):
    assert mt.iso_info(tmp_path / "gone.mp4") == (None, None, None)


def test_wav_duration_divides_data_bytes_by_byte_rate(tmp_path):
    path = tmp_path / "a.wav"
    path.write_bytes(_wav(8000, 2, 16, 12000))
    assert mt.wav_duration(path) == 1.5


def test_wav_duration_skips_unknown_and_odd_sized_chunks(tmp_path):
    path = tmp_path / "a.wav"
    path.write_bytes(_wav(1000, 1, 8, 500, extra=b"LIST" + struct.pack("<I", 3) + b"abc\x00"))
    assert mt.wav_duration(path) == 0.5


def test_wav_duration_clamps_a_data_size_larger_than_the_file(tmp_path):
    raw = bytearray(_wav(1000, 1, 8, 250))
    at = raw.index(b"data") + 4
    raw[at : at + 4] = struct.pack("<I", 10_000_000)
    path = tmp_path / "a.wav"
    path.write_bytes(bytes(raw))
    assert mt.wav_duration(path) == 0.25


def test_wav_duration_refuses_non_riff_and_rateless_files(tmp_path):
    path = tmp_path / "a.wav"
    path.write_bytes(b"NOPE" + b"\x00" * 40)
    assert mt.wav_duration(path) is None
    path.write_bytes(b"RIFF\x00\x00\x00\x00WAVEdata\x04\x00\x00\x00\x00\x00\x00\x00")
    assert mt.wav_duration(path) is None


def test_flac_duration_reads_streaminfo(tmp_path):
    path = tmp_path / "a.flac"
    path.write_bytes(_flac(44100, 88200))
    assert mt.flac_duration(path) == 2.0


def test_flac_duration_handles_sample_counts_beyond_32_bits(tmp_path):
    path = tmp_path / "a.flac"
    samples = (1 << 32) + 96000
    path.write_bytes(_flac(96000, samples))
    assert mt.flac_duration(path) == round(samples / 96000, 3)


def test_flac_duration_refuses_short_or_foreign_files(tmp_path):
    path = tmp_path / "a.flac"
    path.write_bytes(b"fLaC\x00")
    assert mt.flac_duration(path) is None
    path.write_bytes(b"OggS" + bytes(_flac(44100, 100)[4:]))
    assert mt.flac_duration(path) is None
    path.write_bytes(_flac(0, 100))
    assert mt.flac_duration(path) is None


def test_media_info_routes_by_kind_and_extension(tmp_path):
    wav = tmp_path / "a.wav"
    wav.write_bytes(_wav(1000, 1, 8, 2000))
    assert mt.media_info(wav, mt.Detected("audio", "wav", "audio/wav")) == (None, None, 2.0)
    mp4 = tmp_path / "a.mp4"
    mp4.write_bytes(_mp4(1000, 1000, 64, 48))
    assert mt.media_info(mp4, mt.Detected("video", "mp4", "video/mp4")) == (64, 48, 1.0)
    assert mt.media_info(mp4, mt.Detected("video", "webm", "video/webm")) == (None, None, None)


def test_image_size_reads_dimensions_and_tolerates_junk(tmp_path):
    from PIL import Image

    path = tmp_path / "a.png"
    Image.new("RGB", (7, 3)).save(path)
    assert mt.image_size(path) == (7, 3)
    assert mt.media_info(path, mt.Detected("image", "png", "image/png")) == (7, 3, None)
    junk = tmp_path / "b.png"
    junk.write_bytes(b"not an image")
    assert mt.image_size(junk) == (None, None)


def test_image_size_swaps_sides_for_rotated_exif(tmp_path):
    from PIL import Image

    path = tmp_path / "a.jpg"
    image = Image.new("RGB", (8, 4))
    exif = image.getexif()
    exif[0x0112] = 6
    image.save(path, exif=exif)
    assert mt.image_size(path) == (4, 8)
