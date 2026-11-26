"""Photo handling: validation, EXIF extraction, privacy-safe re-encoding, and dHash."""

import io
from dataclasses import dataclass
from datetime import UTC, datetime

from PIL import Image, ImageOps, UnidentifiedImageError
from PIL.ExifTags import IFD

MAX_UPLOAD_BYTES = 12 * 1024 * 1024
MAX_PIXELS = 40_000_000
STORE_MAX_SIDE = 1600
ALLOWED_FORMATS = frozenset({"JPEG", "PNG", "WEBP", "MPO"})

Image.MAX_IMAGE_PIXELS = MAX_PIXELS


class ImageError(ValueError):
    pass


@dataclass(frozen=True)
class ExifInfo:
    lat: float | None
    lon: float | None
    taken_at: datetime | None


@dataclass(frozen=True)
class ProcessedPhoto:
    jpeg: bytes  # re-encoded, EXIF stripped (no citizen location leaks from stored files)
    dhash: int  # signed 64-bit, fits Postgres BIGINT
    exif: ExifInfo
    width: int
    height: int


def _to_signed64(value: int) -> int:
    return value - (1 << 64) if value >= (1 << 63) else value


def dhash(img: Image.Image) -> int:
    """64-bit difference hash: robust to resizing, compression and small lighting changes."""
    small = img.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    px = small.tobytes()  # one byte per pixel in "L" mode
    bits = 0
    for row in range(8):
        for col in range(8):
            left = px[row * 9 + col]
            right = px[row * 9 + col + 1]
            bits = (bits << 1) | (1 if left > right else 0)
    return _to_signed64(bits)


def hamming(a: int, b: int) -> int:
    return ((a ^ b) & ((1 << 64) - 1)).bit_count()


def similarity_percent(a: int, b: int) -> int:
    return round((1 - hamming(a, b) / 64) * 100)


def _ratio(value: object) -> float:
    return float(value)  # type: ignore[arg-type]  # PIL IFDRational supports float()


def _gps_coord(values: object, ref: object) -> float | None:
    if not isinstance(values, tuple) or len(values) != 3:
        return None
    try:
        coord = _ratio(values[0]) + _ratio(values[1]) / 60 + _ratio(values[2]) / 3600
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    if str(ref).upper() in {"S", "W"}:
        coord = -coord
    return coord


def read_exif(img: Image.Image) -> ExifInfo:
    try:
        exif = img.getexif()
    except Exception:  # noqa: BLE001 - malformed EXIF must never block a report
        return ExifInfo(None, None, None)
    lat = lon = None
    gps = exif.get_ifd(IFD.GPSInfo)
    if gps:
        lat = _gps_coord(gps.get(2), gps.get(1))
        lon = _gps_coord(gps.get(4), gps.get(3))
        if lat is not None and not -90 <= lat <= 90:
            lat = None
        if lon is not None and not -180 <= lon <= 180:
            lon = None
    taken_at = None
    raw = exif.get_ifd(IFD.Exif).get(36867) or exif.get(306)  # DateTimeOriginal / DateTime
    if isinstance(raw, str):
        try:
            # EXIF stores local time without a zone. It is only used for coarse age
            # (days), so a few hours of offset do not matter; treat it as UTC.
            taken_at = datetime.strptime(raw.strip(), "%Y:%m:%d %H:%M:%S").replace(tzinfo=UTC)
        except ValueError:
            taken_at = None
    return ExifInfo(lat, lon, taken_at)


def process_photo(data: bytes) -> ProcessedPhoto:
    if not data:
        raise ImageError("The photo is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ImageError("The photo is larger than 12 MB.")
    try:
        img = Image.open(io.BytesIO(data))
        fmt = img.format
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ImageError("That file is not a readable photo.") from exc
    if fmt not in ALLOWED_FORMATS:
        raise ImageError("Upload a JPEG, PNG or WebP photo.")

    exif = read_exif(img)
    upright = ImageOps.exif_transpose(img).convert("RGB")
    upright.thumbnail((STORE_MAX_SIDE, STORE_MAX_SIDE), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    upright.save(out, format="JPEG", quality=82, optimize=True, progressive=True)
    return ProcessedPhoto(
        jpeg=out.getvalue(),
        dhash=dhash(upright),
        exif=exif,
        width=upright.width,
        height=upright.height,
    )
