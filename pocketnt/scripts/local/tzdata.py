#!/usr/bin/env python3
"""Writes the computer's time zones into one file as Android has it, for the C library that is linked into the kernel.

    sudo scripts/local/tzdata.py /system/usr/share/zoneinfo/tzdata     (it looks nowhere else)
"""
import pathlib
import struct
import sys

ZONES = pathlib.Path("/usr/share/zoneinfo")

index, data = b"", b""
for f in sorted(ZONES.rglob("*")):
    name = f.relative_to(ZONES).as_posix().encode()
    if name.startswith((b"posix/", b"right/")) or len(name) >= 40 or not f.is_file():
        continue
    zone = f.read_bytes()
    if zone.startswith(b"TZif"):
        index += struct.pack(">40s3I", name, len(data), len(zone), 0)
        data += zone + bytes(-len(zone) % 4)
out = pathlib.Path(sys.argv[1])
out.parent.mkdir(parents=True, exist_ok=True)
start = 12 + 12
out.write_bytes(struct.pack(">12s3I", b"tzdata2026a", start, start + len(index), start + len(index) + len(data)) + index + data)
print(f"{out}: {len(index) // 52} zones")
