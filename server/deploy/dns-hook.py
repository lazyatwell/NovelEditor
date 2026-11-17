#!/usr/bin/env python3
"""Certbot DNS-01 hooks for the single hostname configured by the deployment owner."""
import json
import os
import re
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
from config import PRIVATE, load_config

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(url, method="GET", headers=None, data=None):
    req = Request(url, data=json.dumps(data).encode() if data is not None else None,
                  headers=headers or {}, method=method)
    try:
        with build_opener(NoRedirect()).open(req, timeout=15) as reply:
            return json.load(reply)
    except HTTPError as error:
        raise RuntimeError(f"DNS request failed (HTTP {error.code})") from None


def main(action):
    settings = load_config(private=True)
    active = load_config(PRIVATE / "service.env")
    domain, dns_zone = active["SYNC_DOMAIN"], active["DNS_ZONE"]
    record_name = "_acme-challenge." + domain
    if (not active.get("ACME_STORE") or settings["DNS_ZONE"] != dns_zone or
            os.environ.get("CERTBOT_DOMAIN") != domain or action not in ("auth", "cleanup")):
        raise ValueError("unexpected challenge")
    value = os.environ["CERTBOT_VALIDATION"]
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", value):
        raise ValueError("unexpected challenge value")
    token = settings["CLOUDFLARE_API_TOKEN"]
    if not token:
        raise ValueError("missing CLOUDFLARE_API_TOKEN in the private .env")
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}

    def api(path, method="GET", data=None):
        reply = request("https://api.cloudflare.com/client/v4/" + path, method, headers, data)
        if not reply.get("success"):
            raise RuntimeError("Cloudflare rejected the scoped DNS request")
        return reply["result"]

    zone = settings["CLOUDFLARE_ZONE_ID"]
    if not zone:
        zones = api("zones?" + urlencode({"name": dns_zone}))
        if len(zones) != 1 or zones[0].get("name") != dns_zone:
            raise ValueError("set CLOUDFLARE_ZONE_ID in .env for the configured DNS zone")
        zone = zones[0]["id"]
    if not re.fullmatch(r"[0-9a-f]{32}", zone):
        raise ValueError("invalid Cloudflare zone ID")
    endpoint = "zones/" + zone + "/dns_records"
    if action == "cleanup":
        record_id = os.environ.get("CERTBOT_AUTH_OUTPUT", "").strip()
        if re.fullmatch(r"[0-9a-f]{32}", record_id):
            record = api(endpoint + "/" + record_id)
            if (record.get("type"), record.get("name"), record.get("content")) == ("TXT", record_name, value):
                api(endpoint + "/" + record_id, "DELETE")
        return
    record_id = api(endpoint, "POST", {"type": "TXT", "name": record_name, "content": value, "ttl": 60})["id"]
    if not re.fullmatch(r"[0-9a-f]{32}", record_id):
        raise ValueError("invalid record ID")
    print(record_id, flush=True)  # Certbot supplies stdout only to this challenge's cleanup hook.
    try:
        deadline = time.monotonic() + 180
        query = urlencode({"name": record_name, "type": "TXT"})
        while time.monotonic() < deadline:
            for base in ("https://cloudflare-dns.com/dns-query?", "https://dns.google/resolve?"):
                reply = request(base + query, headers={"Accept": "application/dns-json"})
                if not any(v.get("type") == 16 and v.get("data", "").strip('"') == value for v in reply.get("Answer", [])):
                    break
            else:
                return
            time.sleep(5)
        raise TimeoutError("TXT propagation timed out")
    except Exception:
        api(endpoint + "/" + record_id, "DELETE")
        raise


if __name__ == "__main__":
    main(sys.argv[1])
