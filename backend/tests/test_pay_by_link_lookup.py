"""Offline tests with synthetic links only."""
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from uuid import UUID

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app" / "services"))
    from pay_by_link_lookup import lookup_links, LookupError, BASE
else:
    from app.services.pay_by_link_lookup import lookup_links, LookupError, BASE


class TestLookup(unittest.TestCase):
    def setUp(self):
        mock = patch("http.client.HTTPSConnection")
        self.addCleanup(mock.stop)
        self.client = mock.start()
        self.conn = self.client.return_value
        self.response = self.conn.getresponse.return_value
        self.response.status = 200
        self.config = dict(EASYPAY_ACCOUNT_ID="dummy", EASYPAY_API_KEY="dummy", EASYPAY_API_URL=BASE)

    def query(self):
        return lookup_links(self.config, amount=Decimal("5.00"),
                            expires_utc=datetime(2027, 1, 15, 23, 59, 59, tzinfo=timezone.utc))

    def test_pages(self):
        item = dict(type="SINGLE", status="ACTIVE", expiration_time="2027-01-15T23:59:59Z",
                    payment=dict(methods=["MBW", "MB"], single=dict(requested_amount="5.00")),
                    communication_channels=["SMS"], id=str(UUID(int=1)))
        other = dict(item, id=str(UUID(int=2)), expiration_time="2027-01-15T12:00:00Z")
        self.response.read.side_effect = [
            json.dumps(dict(metadata=dict(next_cursor="a+b"), data=[other])),
            json.dumps(dict(metadata=dict(next_cursor=""), data=[item]))]
        result = self.query()
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0].next_check, "WAIT_FOR_PAYMENT_ID")
        self.assertEqual(self.conn.request.call_count, 2)
        for call in self.conn.request.call_args_list:
            self.assertEqual(call.args[0], "GET")
            self.assertTrue(call.args[1].startswith("/2.0/link?"))
            self.assertIn("expiration_time=", call.args[1])
            self.assertNotIn("dummy", call.args[1])
        self.assertIn("cursor=a%2Bb", self.conn.request.call_args.args[1])

    def test_wrong_host(self):
        self.config["EASYPAY_API_URL"] = "https://example.com"
        self.assertRaises(LookupError, self.query)
        self.client.assert_not_called()

    def test_missing_key(self):
        del self.config["EASYPAY_API_KEY"]
        self.assertRaises(LookupError, self.query)
        self.client.assert_not_called()

    def test_refused_or_redirected(self):
        for status in (302, 403, 429, 500):
            self.response.status = status
            self.assertRaises(LookupError, self.query)
        self.assertEqual(self.conn.request.call_count, 4)
        self.assertEqual(self.conn.close.call_count, 4)


if __name__ == "__main__":
    unittest.main()
