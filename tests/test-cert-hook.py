import importlib.util
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

deploy = Path(__file__).resolve().parents[1] / "server/deploy"
sys.path.insert(0, str(deploy))
spec = importlib.util.spec_from_file_location("hook", deploy / "dns-hook.py")
hook = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hook)


class DNSHookTest(unittest.TestCase):
    def setUp(self):
        self.zone = "1" * 32
        self.record = "2" * 32
        self.value = "a" * 43
        self.calls = []
        self.domain = "sync.example.com"
        self.txt = "_acme-challenge." + self.domain
        config = patch.object(hook, "load_config", return_value={"SYNC_DOMAIN": self.domain, "DNS_ZONE": "example.com",
                              "CLOUDFLARE_API_TOKEN": "scoped-fixture", "CLOUDFLARE_ZONE_ID": "", "ACME_STORE": "acme"})
        config.start()
        self.addCleanup(config.stop)

    def reply(self, url, method="GET", headers=None, data=None):
        self.calls.append((url, method, data))
        if url.startswith("https://api.cloudflare.com/"):
            self.assertEqual(headers["Authorization"], "Bearer scoped-fixture")
            if "/zones?" in url:
                return {"success": True, "result": [{"name": "example.com", "id": self.zone}]}
            if method == "POST":
                self.assertEqual((data["name"], data["content"]), (self.txt, self.value))
                return {"success": True, "result": {"id": self.record}}
            return {"success": True, "result": {"type": "TXT", "name": self.txt, "content": self.value}}
        self.assertNotIn("Authorization", headers)
        return {"Answer": [{"type": 16, "data": '"' + self.value + '"'}]}

    def test_auth_and_clean_exact_record(self):
        with patch.dict(os.environ, CERTBOT_DOMAIN=self.domain, CERTBOT_VALIDATION=self.value, CERTBOT_AUTH_OUTPUT=self.record), \
                patch.object(hook, "request", self.reply), patch("builtins.print") as output:
            hook.main("auth")
            output.assert_called_once_with(self.record, flush=True)
            hook.main("cleanup")
        writes = [(u, m) for u, m, _ in self.calls if m != "GET"]
        root = "https://api.cloudflare.com/client/v4/zones/" + self.zone + "/dns_records"
        self.assertEqual(writes, [(root, "POST"), (root + "/" + self.record, "DELETE")])

    def test_different_domain_rejected(self):
        with patch.dict(os.environ, CERTBOT_DOMAIN="elsewhere.example"), self.assertRaises(ValueError):
            hook.main("auth")

    def test_edited_input_does_not_authorize_an_inactive_domain(self):
        desired = {"SYNC_DOMAIN": "next.example.com", "DNS_ZONE": "example.com"}
        active = {"SYNC_DOMAIN": self.domain, "DNS_ZONE": "example.com", "ACME_STORE": "acme"}
        with patch.object(hook, "load_config", side_effect=[desired, active]), \
                patch.dict(os.environ, CERTBOT_DOMAIN="next.example.com"), self.assertRaises(ValueError):
            hook.main("auth")


if __name__ == "__main__":
    unittest.main()
