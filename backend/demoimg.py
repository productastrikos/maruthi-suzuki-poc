"""Tiny PNG writer for the sample evidence photos in the demo history (no imaging library needed). The pictures are simple
drawings, clearly samples: a lens being cleaned, a fitted seal kit, a greased lead screw."""
import math
import struct
import zlib


def _png(w, h, px):
    raw = b"".join(b"\x00" + bytes(px[y * w * 3:(y + 1) * w * 3]) for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + \
        chunk(b"IEND", b"")


def photo(kind, w=320, h=240):
    """kind: lens | seal | screw | nameplate"""
    px = bytearray(w * h * 3)
    for y in range(h):
        for x in range(w):
            g = 70 + int(60 * y / h)                     # workshop floor-ish background
            c = (g, g + 6, g + 14)
            if kind == "lens":
                d = math.hypot(x - w * 0.5, y - h * 0.5)
                if d < 78:
                    c = (25, 28, 34)                       # camera body
                if d < 56:
                    v = int(40 + 50 * (1 - d / 56))
                    c = (v, v + 20, v + 60)                # lens glass
                if math.hypot(x - w * 0.43, y - h * 0.4) < 12:
                    c = (235, 240, 250)                    # highlight: clean
            elif kind == "seal":
                d = math.hypot(x - w * 0.5, y - h * 0.55)
                if 40 < d < 70:
                    c = (35, 35, 38)                       # rubber seal ring
                if d < 40:
                    c = (150, 155, 160)                    # steel hub
                if y < 40:
                    c = (200, 60, 40)                      # red machine frame
            elif kind == "screw":
                if abs(x - w * 0.5) < 28:
                    band = int((y + x * 0.4) / 9) % 2
                    c = (165, 135, 60) if band else (120, 95, 35)    # greased thread
            elif kind == "nameplate":
                if 40 < x < w - 40 and 60 < y < h - 60:
                    c = (210, 212, 205)
                    if (y - 60) % 22 in (8, 9, 10) and 60 < x < w - 70:
                        c = (40, 40, 45)                   # engraved lines
            i = (y * w + x) * 3
            px[i:i + 3] = bytes(c)
    return _png(w, h, px)
