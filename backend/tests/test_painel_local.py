"""Simulated Linux container responses and simulated EasyPay, no network."""
import base64
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("panel", Path(__file__).resolve().parents[1] / "scripts/iniciar_painel_local.py")
panel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(panel)


class PanelTest(unittest.TestCase):
    def setUp(self):
        for attr, target in [("get", "pay_by_link_lookup.lookup_links"), ("env", "dotenv.dotenv_values")]:
            p = patch(target)
            setattr(self, attr, p.start())
            self.addCleanup(p.stop)
        p = patch.object(panel, "output")
        self.output = p.start()
        self.addCleanup(p.stop)
        self.user("admin", True)

    def user(self, role, active):
        data = json.dumps(dict(role=role, is_active=active)).encode()
        self.output.return_value = json.dumps([200, base64.b64encode(data).decode(), "application/json"])

    def test_denied(self):
        self.assertEqual(panel.lookup("")[0], 401)
        self.user("collaborator", True)
        self.assertEqual(panel.lookup("Bearer dummy")[0], 403)
        self.user("admin", False)
        self.assertEqual(panel.lookup("Bearer dummy")[0], 403)
        self.env.assert_not_called()
        self.get.assert_not_called()

    def test_no_selection(self):
        for rows, status in [([], 404), ([None, None], 409)]:
            self.get.return_value = rows
            self.assertEqual(panel.lookup("Bearer dummy")[0], status)

    def test_public_fields(self):
        self.get.return_value = [SimpleNamespace(link_status="ACTIVE", next_check="WAIT_FOR_PAYMENT_ID",
            methods=["MBW", "MB"], channels=["SMS"], link_id="PRIVATE")]
        code, result = panel.lookup("Bearer dummy")
        self.assertEqual(code, 200)
        self.assertEqual(set(result), {"state", "check", "methods", "channels", "checked"})
        self.assertNotIn("PRIVATE", json.dumps(result))
        self.assertNotIn("dummy", str(self.get.call_args))

    def test_simultaneous(self):
        with panel.lock:
            self.assertEqual(panel.lookup("Bearer dummy")[0], 429)
        self.get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
