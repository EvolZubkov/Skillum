"""Tests of the PNG encoder and of the decoder that reads screenshots of system tools.

Module: tests.test_png
"""

from __future__ import annotations

import struct
import unittest
import zlib

from skillum_recorder.png import PNG_SIGNATURE, _chunk, bgrx_to_rgb, decode_image, decode_png, encode_png


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def encode_filtered(width: int, height: int, pixels: bytes, bpp: int, filters) -> bytes:
    """Encode a PNG whose rows use the given filters in turn, as image tools write them."""
    stride, rows, prev = width * bpp, b"", bytes(width * bpp)
    for y in range(height):
        line = pixels[y * stride:(y + 1) * stride]
        kind = filters[y % len(filters)]
        out = bytearray()
        for i in range(stride):
            left = line[i - bpp] if i >= bpp else 0
            up = prev[i]
            corner = prev[i - bpp] if i >= bpp else 0
            guess = (0, left, up, (left + up) // 2, _paeth(left, up, corner))[kind]
            out.append((line[i] - guess) & 0xFF)
        rows += bytes([kind]) + bytes(out)
        prev = line
    header = struct.pack(">IIBBBBB", width, height, 8, 2 if bpp == 3 else 6, 0, 0, 0)
    return PNG_SIGNATURE + _chunk(b"IHDR", header) + _chunk(b"IDAT", zlib.compress(rows)) + _chunk(b"IEND", b"")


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

    def test_every_filter_rgb_and_rgba(self) -> None:
        width, height = 9, 10
        rgb = bytes((x * 37 + y * 11 + c * 90) % 256 for y in range(height) for x in range(width) for c in range(3))
        rgba = b"".join(rgb[i:i + 3] + bytes([(i * 7) % 256]) for i in range(0, len(rgb), 3))
        for filters in ([0], [1], [2], [3], [4], [0, 1, 2, 3, 4]):
            self.assertEqual(decode_png(encode_filtered(width, height, rgb, 3, filters)), (width, height, rgb), filters)
            self.assertEqual(decode_png(encode_filtered(width, height, rgba, 4, filters)), (width, height, rgb), filters)

    def test_sub_on_a_wide_row(self) -> None:
        width = 1000
        rgb = bytes((x * 13 + c) % 256 for x in range(width) for c in range(3))
        self.assertEqual(decode_png(encode_filtered(width, 1, rgb, 3, [1])), (width, 1, rgb))

    def test_rejects_wrong_crc_and_variant(self) -> None:
        data = bytearray(encode_png(2, 2, b"\x00" * 12))
        data[-20] ^= 0xFF
        with self.assertRaises(ValueError):
            decode_png(bytes(data))
        grey = PNG_SIGNATURE + _chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 0, 0, 0, 0))
        grey += _chunk(b"IDAT", zlib.compress(b"\x00\x00")) + _chunk(b"IEND", b"")
        with self.assertRaises(ValueError):
            decode_png(grey)

    def test_ppm(self) -> None:
        data = b"P6\n# spectacle\n2 1\n255\n" + b"\x01\x02\x03\x04\x05\x06"
        self.assertEqual(decode_image(data), (2, 1, b"\x01\x02\x03\x04\x05\x06"))
        self.assertEqual(decode_image(encode_png(1, 1, b"\x07\x08\x09")), (1, 1, b"\x07\x08\x09"))
        for bad in (b"P6 2 1 65535\n" + b"\x00" * 12, b"P6 2 1 255\n\x00", b"GIF89a"):
            with self.assertRaises(ValueError):
                decode_image(bad)

    def test_bgrx_to_rgb(self) -> None:
        self.assertEqual(bgrx_to_rgb(b"\x01\x02\x03\xff\x0a\x0b\x0c\x00"), b"\x03\x02\x01\x0c\x0b\x0a")
        with self.assertRaises(ValueError):
            bgrx_to_rgb(b"\x00\x00\x00")


if __name__ == "__main__":
    unittest.main()
