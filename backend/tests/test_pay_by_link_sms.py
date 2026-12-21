"""Offline checks with dummy credentials, no requests to EasyPay."""
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app/services"))
import pay_by_link_sms as sms

ORDER = dict(member="A200", name="Teste", phone="91 000 00 00", amount="5,00",
             expires="2035-01-15", description="Mensalidade", methods=["MBW", "MB"])


def config():
    return dict(EASYPAY_API_URL="https://api.prod.easypay.pt/2.0",
                EASYPAY_API_KEY="dummy", EASYPAY_ACCOUNT_ID="fake")


class TestSms(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.sms = sms.Sms(self.directory, True)
        mock = patch.object(sms.http.client, "HTTPSConnection")
        self.conn = mock.start()
        self.addCleanup(mock.stop)
        self.res = self.conn.return_value.getresponse.return_value
        self.res.status = 201
        self.res.read.return_value = b'{"id":"test","communication_channels":["SMS"]}'
        quiet = patch("builtins.print")
        quiet.start()
        self.addCleanup(quiet.stop)

    def prepare(self):
        _, data = self.sms.handle("local", {"prepare": ORDER}, config)
        return dict(token=data["token"], confirm=True,review=data["review"])

    def test_simulation(self):
        service = sms.Sms(self.directory)
        self.assertEqual(service.handle("local", {"prepare": ORDER}, None)[1]["mode"], "simulation")
        self.assertEqual(service.handle("local", self.prepare(), config)[0], 403)
        self.conn.assert_not_called()

    def test_payload(self):
        for methods in (["MB"], ["MBW"], ["MB","MBW"]):
            body = sms.payload(sms.normalize(dict(ORDER, methods=methods)), "k")
            self.assertEqual(body["communication_channels"], ["SMS"])
            self.assertEqual(body["payment"]["methods"], methods)
            self.assertEqual(body["customer"], dict(phone="+351910000000", language="PT", name="Teste"))
            self.assertEqual(body["payment"]["single"]["requested_amount"], "5.00")

    def test_invalid(self):
        for changes in (dict(methods=[]),dict(methods=["CC"]),dict(phone="900"),dict(amount="NaN"),
                        dict(amount="0"),dict(expires="2020-03-01"),dict(email="x")):
            self.assertEqual(self.sms.handle("local", {"prepare": dict(ORDER, **changes)}, config)[0], 422)
        self.conn.assert_not_called()

    def test_confirmation(self):
        data = self.prepare()
        self.assertEqual(self.sms.handle("other", data, config)[0], 403)
        self.assertEqual(self.sms.handle("local", dict(data,confirm=False), config)[0], 403)
        self.assertEqual(self.sms.handle("local", data, config)[0], 403)
        self.conn.assert_not_called()

    def test_expired(self):
        data = self.prepare()
        with patch.object(sms.time, "monotonic", return_value=self.sms.pending[-1]+1):
            self.assertEqual(self.sms.handle("local", data, config)[0], 403)
        self.conn.assert_not_called()

    def test_success(self):
        data = self.prepare()
        self.assertEqual(self.sms.handle("local", data, config), (200, {"created":True,"sms":True}))
        self.assertEqual(self.sms.handle("local", data, config)[0], 403)
        self.assertEqual(self.sms.handle("local", self.prepare(), config)[0], 409)
        self.conn.assert_called_once_with("api.prod.easypay.pt", timeout=40)
        self.assertEqual(self.conn.return_value.request.call_args.args[:2], ("POST","/2.0/link"))

    def test_timeout(self):
        self.res.read.side_effect = TimeoutError
        self.assertEqual(self.sms.handle("local", self.prepare(), config)[0],502)
        self.sms = sms.Sms(self.directory, True)
        self.assertEqual(self.sms.handle("local", self.prepare(), config)[0],409)
        self.conn.assert_called_once()

    def test_refused(self):
        self.res.status = 403
        self.assertEqual(self.sms.handle("local", self.prepare(), config)[1]["http"],403)
        self.assertFalse(list(self.directory.iterdir()))

    def test_time(self):
        self.assertEqual(sms.expiry(date(2027,3,28)), "2027-03-28T22:59:59Z")
        self.assertEqual(sms.expiry(date(2027,10,31)), "2027-10-31T23:59:59Z")


if __name__ == "__main__":
    unittest.main()
