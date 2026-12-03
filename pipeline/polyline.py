"""Google's encoded polyline format (precision 5), the one shared copy.

Points are (lon, lat) everywhere in the pipeline; the encoded string holds
lat then lon, as Google's format does. Coordinates are rounded with Python's
round() to 5 decimals before encoding.
"""
from __future__ import annotations


def encode(coords) -> str:
    """Encode (lon, lat) points as a polyline string."""
    out, prev = [], (0, 0)
    for lon, lat in coords:
        cur = (round(lat * 1e5), round(lon * 1e5))
        for v, p in zip(cur, prev):
            d = v - p
            d = ~(d << 1) if d < 0 else d << 1
            while d >= 0x20:
                out.append(chr((0x20 | (d & 0x1F)) + 63))
                d >>= 5
            out.append(chr(d + 63))
        prev = cur
    return "".join(out)


def decode(s: str) -> list[tuple[float, float]]:
    """Decode a polyline string to (lon, lat) points."""
    out, i, lat, lon = [], 0, 0, 0
    while i < len(s):
        for k in (0, 1):
            shift = result = 0
            while True:
                b = ord(s[i]) - 63
                i += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            d = ~(result >> 1) if result & 1 else result >> 1
            if k == 0:
                lat += d
            else:
                lon += d
        out.append((lon / 1e5, lat / 1e5))
    return out
