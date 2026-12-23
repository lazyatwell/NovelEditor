"""Compare two signed APKs built with the same version, sources and ABIs."""
import argparse
import hashlib
import re
import struct
import zipfile
from pathlib import Path


def payload(apk):
    names = apk.namelist()
    assert len(names) == len(set(names)), "duplicate ZIP entries"
    return {n for n in names if not re.fullmatch(r"META-INF/(MANIFEST\.MF|[^/]+\.(SF|RSA|DSA|EC))", n, re.I)}


def check_elf(data):
    assert data.startswith(b"\x7fELF")
    if data[4] != 2:  # 16 KB page compatibility applies to the 64-bit runtimes.
        return
    offset, = struct.unpack_from("<Q", data, 32)
    stride, count = struct.unpack_from("<HH", data, 54)
    loads = 0
    for i in range(count):
        kind, _, start, address, _, _, _, alignment = struct.unpack_from("<II6Q", data, offset + i * stride)
        if kind == 1:
            loads += 1
            assert alignment >= 16384 and (start - address) % 16384 == 0, "unaligned ELF LOAD"
    assert loads


def compare(original, optimized):
    with zipfile.ZipFile(original) as before, zipfile.ZipFile(optimized) as after:
        names = payload(before)
        assert names == payload(after)
        assert {"AndroidManifest.xml", "classes.dex", "assets/nsh/bundle.nshc", "resources.arsc"} <= names
        assert after.getinfo("resources.arsc").compress_type == zipfile.ZIP_STORED
        assert any(n.startswith("lib/") and n.endswith("/libnsh.so") for n in names)
        for name in sorted(names):
            a, b = before.read(name), after.read(name)
            if name == "AndroidManifest.xml":
                # aapt checks the attribute name during packaging. Only its typed
                # boolean may change in the final signed binary manifest.
                assert len(a) == len(b)
                changed = [i for i, (x, y) in enumerate(zip(a, b)) if x != y]
                assert len(changed) == 4 and changed[-1] == changed[0] + 3
                pos = changed[0]
                assert a[pos - 4:pos + 4] == bytes.fromhex("08 00 00 12 00 00 00 00")
                assert b[pos:pos + 4] == b"\xff" * 4
                continue
            assert a == b, name
            if name.startswith("lib/") and name.endswith(".so"):
                assert before.getinfo(name).compress_type == zipfile.ZIP_STORED
                assert after.getinfo(name).compress_type == zipfile.ZIP_DEFLATED
                check_elf(b)
            print(name, len(b), after.getinfo(name).compress_size, hashlib.sha256(b).hexdigest())
    old, new = original.stat().st_size, optimized.stat().st_size
    assert new * 2 < old, "expected at least 50% reduction for NSH 0.5.1"
    print(f"{old} -> {new} bytes ({1 - new / old:.1%} smaller)")
    print("APK SHA-256", hashlib.sha256(optimized.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("optimized", type=Path)
    args = parser.parse_args()
    compare(args.original, args.optimized)
