"""Offline beta checks. No external traffic or customer data."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app/services"))
from pay_by_link_sms import Sms, normalize, mobile

def cfg():
    return dict(EASYPAY_ACCOUNT_ID="a", EASYPAY_API_KEY="fake",
                EASYPAY_API_URL="https://api.prod.easypay.pt/2.0")


def order(i):
    return dict(member=f"A{i}", name="Ficticio", phone="910000000", country="PT",
                expires="2035-01-15", description="Teste", methods=["MBW"], amount="5,00 €")


class Beta(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.sms = Sms(self.directory, True)

    def test_parallel_reads(self):
        with self.sms.lock:
            self.assertEqual(self.sms.handle("session", {"access":True}, cfg)[0], 200)
            self.assertEqual(self.sms.handle("session", {"recent":True}, cfg)[0], 200)
            self.assertEqual(self.sms.handle("session", {"prepare":order(1)}, cfg)[0], 409)
            self.assertEqual(self.sms.handle("session", {"confirm":True}, cfg)[0], 409)

    def test_mobile(self):
        for raw, country, normalized in [
            ("+351 910 000 000","PT","+351910000000"), ("00351910000000","PT","+351910000000"),
            ("612345678","ES","+34612345678"), ("06 12 34 56 78","FR","+33612345678"),
            ("07700 123456","GB","+447700123456"), ("11987654321","BR","+5511987654321")]:
            with self.subTest(country=country):
                self.assertEqual(mobile(raw, country), normalized)

    def test_mismatch(self):
        for phone, region in [("+34612345678","PT"),("212345678","PT"),("912","PT"),("910000000","XX")]:
            with self.assertRaises(ValueError):
                mobile(phone, region)

    def test_amount(self):
        for amount in ("5","5.00","5,00€","5,00 €"):
            self.assertEqual(normalize(dict(order(1),amount=amount))["amount"],"5.00")

    def test_simulation(self):
        service = Sms(self.directory)
        service.handle("session", {"prepare":order(1)}, cfg)
        _, data = service.handle("session", {"recent":True}, cfg)
        self.assertEqual(data["countries"]["PT"], 351)
        self.assertEqual(data["items"], [])

    @patch("builtins.print")
    @patch("pay_by_link_sms.create",return_value=(200,{"created":True,"sms":True}))
    def test_history(self, create, log):
        for i in range(12):
            _, data = self.sms.handle("session", {"prepare":order(i)}, cfg)
            self.sms.handle("session",dict(token=data["token"],confirm=True,review=data["review"]), cfg)
        service = Sms(self.directory)
        _, result = service.handle("session", {"recent":True}, cfg)
        self.assertEqual([row["member"] for row in result["items"]],[f"A{i}" for i in range(11,1,-1)])
        for hidden in ["Ficticio","910000000","fake","session"]:
            self.assertNotIn(hidden,str(result))
        other = lambda: dict(cfg(), EASYPAY_ACCOUNT_ID="b")
        self.assertEqual(service.handle("session", {"recent":True}, other)[1]["items"],[])


if __name__ == "__main__":
    unittest.main()
