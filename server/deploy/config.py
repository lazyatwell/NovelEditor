"""Parse the owner's .env as data. Only nonsecret fields can be queried on stdout."""
import json
import os
import re
import stat
import sys
from pathlib import Path, PurePosixPath

SERVICE_KEYS = ("SYNC_DOMAIN", "SYNC_PORT", "DNS_ZONE", "TLS_CERT_FILE", "TLS_KEY_FILE")
SECRET = "CLOUDFLARE_API_TOKEN"
ZONE_ID = "CLOUDFLARE_ZONE_ID"
CONFIG_KEYS = (*SERVICE_KEYS, SECRET, ZONE_ID)
PRIVATE = Path.home() / ".config/novel-editor-sync"


def private_text(path):
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(fd, encoding="utf-8-sig") as file:
        info = os.fstat(file.fileno())
        if not stat.S_ISREG(info.st_mode) or (os.name == "posix" and
                (info.st_uid != os.getuid() or info.st_mode & 0o077)):
            raise PermissionError("Credential file must be owner-only (chmod 600).")
        return file.read()


def load_config(path=None, *, private=False):
    path = Path(path) if path else PRIVATE / ".env"
    data = private_text(path) if private else path.read_text(encoding="utf-8-sig")
    values = {}
    for line in data.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        key, sep, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not sep or not re.fullmatch(r"[A-Z_][A-Z_0-9]*", key):
            raise ValueError("invalid .env assignment")
        if key not in (*CONFIG_KEYS, "ACME_STORE"):
            continue
        if key in values:
            raise ValueError("duplicate " + key)
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        values[key] = value
    for field in ("SYNC_DOMAIN", "DNS_ZONE"):
        name = values.get(field, "").lower()
        if field == "DNS_ZONE" and not name and values.get("TLS_CERT_FILE"):
            values[field] = ""
            continue
        if len(name) > 253 or "." not in name or not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in name.split(".")):
            raise ValueError("invalid " + field)
        values[field] = name
    domain, zone = values["SYNC_DOMAIN"], values["DNS_ZONE"]
    if not values.get("TLS_CERT_FILE") and domain != zone and not domain.endswith("." + zone):
        raise ValueError("SYNC_DOMAIN must belong to DNS_ZONE")
    if not re.fullmatch(r"[0-9]{1,5}", values.get("SYNC_PORT", "")) or not 1 <= int(values["SYNC_PORT"]) <= 65535:
        raise ValueError("invalid SYNC_PORT")
    values["SYNC_PORT"] = str(int(values["SYNC_PORT"]))
    for field in ("TLS_CERT_FILE", "TLS_KEY_FILE"):
        value = values.setdefault(field, "")
        if value and (not PurePosixPath(value).is_absolute() or any(c in value for c in '"\\\n\r\t$`')):
            raise ValueError("use an absolute certificate path for " + field)
    if bool(values["TLS_CERT_FILE"]) != bool(values["TLS_KEY_FILE"]):
        raise ValueError("supply both certificate paths or leave both empty")
    values.setdefault(SECRET, "")
    values.setdefault(ZONE_ID, "")
    return values


def write_private(path, values, keys):
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600),
                   "w", encoding="utf-8", newline="\n") as file:
        for key in keys:
            if key == SECRET:
                file.write("# 两个 TLS 路径均留空时，使用本区域的 Cloudflare Token 进行 DNS-01 签发和续签。\n")
            file.write(key + "=" + json.dumps(values[key], ensure_ascii=False) + "\n")


def prepare(source, installed, output):
    values = load_config(source)
    installed = Path(installed)
    if not values["TLS_CERT_FILE"] and (not values[SECRET] or not values[ZONE_ID]):
        old = load_config(installed, private=True) if installed.is_file() else {}
        if old.get("DNS_ZONE") == values["DNS_ZONE"]:
            for key, legacy_name in ((SECRET, "cloudflare-token"), (ZONE_ID, "cloudflare-zone-id")):
                if not values[key]:
                    values[key] = old.get(key, "")
                    legacy = installed.parent / legacy_name
                    if not values[key] and legacy.is_file():
                        values[key] = (private_text(legacy) if key == SECRET else legacy.read_text(encoding="utf-8")).strip()
    if not values["TLS_CERT_FILE"] and not values[SECRET]:
        raise ValueError("Set CLOUDFLARE_API_TOKEN in the private .env for DNS-01, or supply both TLS files.")
    if values[SECRET] and (len(values[SECRET]) > 4096 or not re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", values[SECRET])):
        raise ValueError("invalid CLOUDFLARE_API_TOKEN format")
    if values[ZONE_ID] and not re.fullmatch(r"[0-9a-f]{32}", values[ZONE_ID]):
        raise ValueError("invalid CLOUDFLARE_ZONE_ID")
    write_private(output, values, CONFIG_KEYS)


def runtime(source, store, output):
    values = load_config(source, private=True)
    if store not in ("", "acme", "acme-domains/" + values["SYNC_DOMAIN"]):
        raise ValueError("invalid certificate store")
    values["ACME_STORE"] = store
    write_private(output, values, (*SERVICE_KEYS, "ACME_STORE"))


def main(args):
    if len(args) == 4 and args[0] == "prepare":
        prepare(*args[1:])
    elif len(args) == 4 and args[0] == "runtime":
        runtime(*args[1:])
    elif len(args) == 2 and args[1] in (*SERVICE_KEYS, "ACME_STORE"):
        print(load_config(args[0])[args[1]])
    else:
        sys.exit("Expected prepare, runtime, or a nonsecret config field.")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (ValueError, OSError, KeyError) as error:
        sys.exit(str(error))
