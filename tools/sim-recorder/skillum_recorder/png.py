"""Lossless PNG encoder on the standard library (``zlib`` and ``struct``).

Frames are written as 8-bit truecolour (RGB) without interlacing. Every scanline uses
filter type 0 (None): per-byte filters cost seconds per frame in pure Python, while
``zlib`` already finds the long repeats that make UI screenshots compress well.

The decoder reads what a system screenshot tool writes (the Wayland reduced mode): 8-bit
RGB or RGBA PNG with any filters, and binary PPM. Rows filtered with None, Sub or Up are
undone on whole rows at once with big-integer arithmetic; Average and Paeth fall back to a
per-byte loop, which is slow on full screens, so the reduced mode asks the tool for PPM.

Module: skillum_recorder.png
"""

from __future__ import annotations

import struct
import zlib
from typing import List, Tuple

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


#: Decoded image: width, height and packed RGB rows top to bottom.
Image = Tuple[int, int, bytes]


def decode_image(data: bytes) -> Image:
    """Decode a PNG or a binary PPM file into packed RGB.

    Args:
        data: The whole file.

    Returns:
        Width, height and ``width * height * 3`` bytes of RGB.

    Raises:
        ValueError: For another format, an unsupported variant or a damaged file.
    """
    if data[:8] == PNG_SIGNATURE:
        return decode_png(data)
    if data[:2] == b"P6":
        return decode_ppm(data)
    raise ValueError("neither PNG nor PPM")


def decode_ppm(data: bytes) -> Image:
    """Decode a binary PPM (``P6``) with the maximum value 255.

    Args:
        data: The whole file.

    Returns:
        Width, height and RGB.

    Raises:
        ValueError: For another maximum value or a short file.
    """
    fields: List[int] = []
    pos = 2
    while len(fields) < 3:
        while pos < len(data) and data[pos:pos + 1].isspace():
            pos += 1
        if data[pos:pos + 1] == b"#":
            while pos < len(data) and data[pos:pos + 1] not in (b"\n", b"\r"):
                pos += 1
            continue
        start = pos
        while pos < len(data) and data[pos:pos + 1].isdigit():
            pos += 1
        if start == pos:
            raise ValueError("PPM header is damaged")
        fields.append(int(data[start:pos]))
    width, height, maxval = fields
    if maxval != 255 or width < 1 or height < 1:
        raise ValueError("PPM with maximum value %d is not supported" % maxval)
    pos += 1  # one whitespace byte ends the header
    size = width * height * 3
    if len(data) < pos + size:
        raise ValueError("PPM is shorter than its size")
    return width, height, bytes(data[pos:pos + size])


def decode_png(data: bytes) -> Image:
    """Decode an 8-bit RGB or RGBA PNG without interlacing; alpha is dropped.

    Args:
        data: The whole file.

    Returns:
        Width, height and RGB.

    Raises:
        ValueError: For another variant, a wrong CRC or damaged data.
    """
    if data[:8] != PNG_SIGNATURE:
        raise ValueError("not a PNG")
    pos, header, idat = 8, b"", []
    while pos + 12 <= len(data):
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        kind = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        (crc,) = struct.unpack(">I", data[pos + 8 + length:pos + 12 + length])
        if crc != zlib.crc32(kind + body) & 0xFFFFFFFF:
            raise ValueError("PNG chunk %r has a wrong CRC" % kind)
        if kind == b"IHDR":
            header = body
        elif kind == b"IDAT":
            idat.append(body)
        elif kind == b"IEND":
            break
        pos += 12 + length
    if len(header) != 13 or not idat:
        raise ValueError("PNG has no image")
    width, height, depth, colour, _, _, interlace = struct.unpack(">IIBBBBB", header)
    if depth != 8 or colour not in (2, 6) or interlace:
        raise ValueError("PNG variant is not supported: depth %d, colour %d, interlace %d" % (depth, colour, interlace))
    bpp = 3 if colour == 2 else 4
    try:
        raw = zlib.decompress(b"".join(idat))
    except zlib.error as error:
        raise ValueError("PNG data is damaged: %s" % error)
    stride = width * bpp
    if len(raw) < height * (stride + 1):
        raise ValueError("PNG data is shorter than the image")
    ones = int.from_bytes(b"\x01" * stride, "big")
    low, high = ones * 0x7F, ones * 0x80
    rows: List[bytes] = []
    prev = bytes(stride)
    for y in range(height):
        at = y * (stride + 1)
        kind = raw[at]
        line = raw[at + 1:at + 1 + stride]
        if kind == 0:
            pass
        elif kind == 1:
            line = _undo_sub(line, bpp, low, high)
        elif kind == 2:
            line = _add(line, prev, low, high, stride)
        elif kind in (3, 4):
            line = _undo_slow(line, prev, bpp, kind)
        else:
            raise ValueError("PNG filter %d is unknown" % kind)
        rows.append(line)
        prev = line
    pixels = b"".join(rows)
    if bpp == 3:
        return width, height, pixels
    rgb = bytearray(width * height * 3)
    rgb[0::3] = pixels[0::4]
    rgb[1::3] = pixels[1::4]
    rgb[2::3] = pixels[2::4]
    return width, height, bytes(rgb)


def _swar(a: int, b: int, low: int, high: int) -> int:
    """Add two rows packed into integers byte by byte, modulo 256, without carries."""
    return ((a & low) + (b & low)) ^ ((a ^ b) & high)


def _add(line: bytes, prev: bytes, low: int, high: int, stride: int) -> bytes:
    """Undo the Up filter: every byte plus the byte above it."""
    total = _swar(int.from_bytes(line, "big"), int.from_bytes(prev, "big"), low, high)
    return total.to_bytes(stride, "big")


def _undo_sub(line: bytes, bpp: int, low: int, high: int) -> bytes:
    """Undo the Sub filter: a running sum per channel, done as a doubling scan."""
    stride = len(line)
    total = int.from_bytes(line, "big")
    shift = bpp
    while shift < stride:
        # Byte i moves to i + shift: towards the less significant end of the integer.
        total = _swar(total, total >> (8 * shift), low, high)
        shift *= 2
    return total.to_bytes(stride, "big")


def _undo_slow(line: bytes, prev: bytes, bpp: int, kind: int) -> bytes:
    """Undo the Average (3) or Paeth (4) filter byte by byte."""
    out = bytearray(line)
    for i in range(len(out)):
        left = out[i - bpp] if i >= bpp else 0
        up = prev[i]
        if kind == 3:
            out[i] = (out[i] + ((left + up) >> 1)) & 0xFF
            continue
        corner = prev[i - bpp] if i >= bpp else 0
        p = left + up - corner
        pa, pb, pc = abs(p - left), abs(p - up), abs(p - corner)
        if pa <= pb and pa <= pc:
            guess = left
        elif pb <= pc:
            guess = up
        else:
            guess = corner
        out[i] = (out[i] + guess) & 0xFF
    return bytes(out)
