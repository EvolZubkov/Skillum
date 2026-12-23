"""Tests of the PNG encoder: a full decoder in the test reads back what was written.

Module: tests.test_png
"""

from __future__ import annotations

import struct
import unittest
import zlib

from skillum_recorder.png import PNG_SIGNATURE, bgrx_to_rgb, encode_png


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def decode_png(data: bytes):
    """Decode an 8-bit RGB PNG with any filters; check every CRC on the way."""
    assert data[:8] == PNG_SIGNATURE, "signature"
    pos, chunks = 8, []
    while pos < len(data):
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        kind = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        (crc,) = struct.unpack(">I", data[pos + 8 + length:pos + 12 + length])
        assert crc == zlib.crc32(kind + body) & 0xFFFFFFFF, "crc of %r" % kind
        chunks.append((kind, body))
        pos += 12 + length
    assert chunks[0][0] == b"IHDR" and chunks[-1][0] == b"IEND"
    width, height, depth, colour, _, _, interlace = struct.unpack(">IIBBBBB", chunks[0][1])
    assert (depth, colour, interlace) == (8, 2, 0)
    raw = zlib.decompress(b"".join(body for kind, body in chunks if kind == b"IDAT"))
    stride, out, prev = width * 3, bytearray(), bytearray(width * 3)
    for y in range(height):
        kind = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            left = line[i - 3] if i >= 3 else 0
            up = prev[i]
            corner = prev[i - 3] if i >= 3 else 0
            line[i] = (line[i] + (0, left, up, (left + up) // 2, _paeth(left, up, corner))[kind]) & 0xFF
        out += line
        prev = line
    return width, height, bytes(out)


class PngTest(unittest.TestCase):
    def test_round_trip(self) -> None:
        width, height = 7, 5
        rgb = bytes((x * 30 + y) % 256 for y in range(height) for x in range(width) for _ in range(3))
        self.assertEqual(decode_png(encode_png(width, height, rgb)), (width, height, rgb))

    def test_one_pixel(self) -> None:
        self.assertEqual(decode_png(encode_png(1, 1, b"\x01\x02\x03")), (1, 1, b"\x01\x02\x03"))

    def test_rejects_wrong_size(self) -> None:
        with self.assertRaises(ValueError):
            encode_png(2, 2, b"\x00" * 11)
        with self.assertRaises(ValueError):
            encode_png(0, 2, b"")

    def test_ui_screenshot_compresses(self) -> None:
        width, height = 400, 300
        rgb = b"\xff\xff\xff" * (width * height)
        self.assertLess(len(encode_png(width, height, rgb)), 2000)

    def test_bgrx_to_rgb(self) -> None:
        self.assertEqual(bgrx_to_rgb(b"\x01\x02\x03\xff\x0a\x0b\x0c\x00"), b"\x03\x02\x01\x0c\x0b\x0a")
        with self.assertRaises(ValueError):
            bgrx_to_rgb(b"\x00\x00\x00")


if __name__ == "__main__":
    unittest.main()
