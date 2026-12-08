"""Verify the public Linux payload and the separately configured native capabilities."""
import argparse
import hashlib
import json
import os
import re
import subprocess
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def config(path):
    values = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values


example = config(ROOT / ".env.example")
local = config(ROOT / ".env") if (ROOT / ".env").exists() else example
native_config = config(Path(os.environ["NOVEL_ENV_FILE"])) if os.environ.get("NOVEL_ENV_FILE") else local
assert example["SYNC_DOMAIN"] == "sync.example.com"
assert example["CLOUDFLARE_API_TOKEN"] == ""
assert not any(example.get(key) for key in ("SYNC_ORIGIN_IP", "DEPLOY_SSH_TARGET", "TLS_KEY_FILE", "TLS_CERT_FILE", "CLOUDFLARE_ZONE_ID"))
private = [local[k].encode() for k in ("SYNC_DOMAIN", "DNS_ZONE", "SYNC_ORIGIN_IP", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID") if local.get(k) and local[k] != example.get(k)]
if local.get("DEPLOY_SSH_TARGET"):
    private.append(("ssh " + local["DEPLOY_SSH_TARGET"]).encode())
token = local.get("CLOUDFLARE_API_TOKEN", "").encode()
if token:
    # Never pass a credential in a command-line argument or print its value on failure.
    public = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=ROOT)
    for entry in filter(None, public.decode("utf-8").split("\0")):
        file = ROOT / entry
        if file.is_file():
            assert token not in file.read_bytes(), entry
    revisions = subprocess.check_output(["git", "rev-list", "--all"], cwd=ROOT, text=True).splitlines()
    for tree in ["--cached", *revisions]:
        scan = subprocess.run(["git", "grep", "--quiet", "-F", "-f", "-", tree, "--"],
                              cwd=ROOT, input=token + b"\n", capture_output=True)
        assert scan.returncode == 1, "Credential check failed in Git index or history"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--manifest", type=Path, default=ROOT / "nsh.json",
                    help="manifest of the release to verify (defaults to the working tree)")
manifest = parser.parse_args().manifest
version = json.loads(manifest.read_text(encoding="utf-8"))
clients = {}
if manifest.resolve() == ROOT / "nsh.json":
    clients = json.loads(subprocess.check_output([
        "node", "--input-type=module", "-e",
        "import {clientVersions} from './lib/client-versions.ts'; console.log(JSON.stringify(clientVersions))",
    ], cwd=ROOT))


def tag(target):
    build = clients[target]["build"] if clients else version["build"]
    return f"{version['version']}-build{build}"


archive = ROOT / "dist/sync" / tag("web") / "novel-editor-sync-linux-amd64.tar.gz"
assert hashlib.sha256(archive.read_bytes()).hexdigest() == Path(str(archive) + ".sha256").read_text().split()[0]
with tarfile.open(archive, "r:gz") as release:
    files = {m.name.removeprefix("./"): m for m in release if m.isfile()}
    if clients:
        assert json.load(release.extractfile(files["web/release.json"])) == {
            key: clients["web"][key] for key in ("version", "build", "stamp")
        }
    assert {"deploy.sh", ".env.example", "SHA256SUMS", "novel-editor-sync"} <= files.keys()
    html = release.extractfile(files["web/index.html"]).read().decode()
    assert '<base href="./app/">' in html
    assert html.count('<script data-cfasync="false"') == 2
    preloaded = re.findall(r'<link rel="modulepreload" href="\./([^"]+)">', html)
    for pattern in (r"nsh\.[a-f0-9]+\.js", r"host\.[a-f0-9]+\.js",
                    r"browser\.[a-f0-9]+/runtime\.js", r"browser\.[a-f0-9]+/page\.js"):
        assert any(re.fullmatch(pattern, name) for name in preloaded), pattern
    assert all("web/app/" + name in files for name in preloaded)
    wasm = "web/app/" + re.search(r'"wasm":"(nsh\.[a-f0-9]+\.wasm)"', html).group(1)
    assert all(wasm + suffix in files for suffix in ("", ".br", ".gz"))
    sums = release.extractfile(files["SHA256SUMS"]).read().decode().splitlines()
    assert len(sums) == len(files) - 1
    for line in sums:
        expected, name = line.split("  ", 1)
        assert name in files and ".env" not in Path(name).parts and "__pycache__" not in Path(name).parts, name
        data = release.extractfile(files[name]).read()
        assert hashlib.sha256(data).hexdigest() == expected, name
        assert not any(address in data for address in private), name

for target, filename, folder in [("windows", "NovelEditor-Windows-x64.zip", "nsh"),
                                 ("android", "NovelEditor.apk", "assets/nsh")]:
    package = ROOT / "dist" / target / tag(target) / filename
    with zipfile.ZipFile(package) as native:
        names = {n.removeprefix("./"): n for n in native.namelist()}
        assert not any(".env" in Path(n).parts for n in names)
        if token:
            assert all(token not in native.read(n) for n in native.namelist()), package.name
        capabilities = json.loads(native.read(names[folder + "/capabilities.json"]))
        if clients:
            assert capabilities["openUrl"]["schemes"] == ["https"]
            assert clients[target]["stamp"].encode() in native.read(names[folder + "/bundle.nshc"])
            info = clients[target]
            marker = ROOT / "dist/updates" / target / f"{info['build']}-{info['stamp']}" / "release.json"
            assert json.loads(marker.read_text()) == {k: info[k] for k in ("version", "build", "stamp")}
            assert info["version"] == version["version"]
        hostname = native_config["SYNC_DOMAIN"].lower()
        port = int(native_config["SYNC_PORT"])
        origin = "https://" + hostname + (f":{port}" if port != 443 else "")
        assert capabilities["network"]["hosts"] == [hostname]
        assert origin.encode() in native.read(names[folder + "/bundle.nshc"])
        for key in ("SYNC_ORIGIN_IP", "DEPLOY_SSH_TARGET", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID"):
            value = local.get(key)
            if value:
                needle = (("ssh " if key == "DEPLOY_SSH_TARGET" else "") + value).encode()
                assert all(needle not in native.read(names[folder + "/" + f]) for f in ("bundle.nshc", "capabilities.json", "app.json"))
print("Verified release checksums, absence of private deployment details from public Linux/Web files, and native host allowlists.")
