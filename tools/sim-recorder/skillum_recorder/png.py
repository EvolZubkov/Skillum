"""Lossless PNG encoder on the standard library (``zlib`` and ``struct``).

Frames are written as 8-bit truecolour (RGB) without interlacing. Every scanline uses
filter type 0 (None): per-byte filters cost seconds per frame in pure Python, while
``zlib`` already finds the long repeats that make UI screenshots compress well.

Module: skillum_recorder.png
"""

from __future__ import annotations

import struct
import zlib

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def _chunk(kind: bytes, data: bytes) -> bytes:
    """Return one PNG chunk: length, type, data and CRC-32 over type and data.

    Args:
        kind: Four-byte chunk type, for example ``b"IHDR"``.
        data: Chunk payload.

    Returns:
        The encoded chunk.
    """
    crc = zlib.crc32(kind)
    crc = zlib.crc32(data, crc) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", crc)


def bgrx_to_rgb(buffer: bytes) -> bytes:
    """Convert 32-bit BGRX or BGRA pixels, as GDI and X11 return them, to packed RGB.

    The conversion uses extended slicing, so it runs in C and stays fast on full frames.

    Args:
        buffer: Pixels, four bytes each, in B, G, R, X order.

    Returns:
        Pixels, three bytes each, in R, G, B order.

    Raises:
        ValueError: If the buffer length is not a multiple of four.
    """
    if len(buffer) % 4:
        raise ValueError("BGRX buffer length must be a multiple of 4")
    count = len(buffer) // 4
    rgb = bytearray(count * 3)
    rgb[0::3] = buffer[2::4]
    rgb[1::3] = buffer[1::4]
    rgb[2::3] = buffer[0::4]
    return bytes(rgb)


def encode_png(width: int, height: int, rgb: bytes, level: int = 6) -> bytes:
    """Encode packed RGB pixels as a PNG file.

    Args:
        width: Image width in pixels, at least 1.
        height: Image height in pixels, at least 1.
        rgb: ``width * height * 3`` bytes, rows top to bottom.
        level: ``zlib`` compression level, 1 (fast) to 9 (small).

    Returns:
        The complete PNG file.

    Raises:
        ValueError: If the size is not positive or the buffer does not match it.
    """
    if width < 1 or height < 1:
        raise ValueError("PNG size must be positive")
    stride = width * 3
    if len(rgb) != stride * height:
        raise ValueError("RGB buffer does not match the image size")
    rows = b"".join(b"\x00" + rgb[y * stride:(y + 1) * stride] for y in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        PNG_SIGNATURE
        + _chunk(b"IHDR", header)
        + _chunk(b"IDAT", zlib.compress(rows, level))
        + _chunk(b"IEND", b"")
    )
