"""Offline regression tests. Run directly with python -B."""
import sys
import unittest
from pathlib import Path
from uuid import UUID

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app" / "services"))
    from pay_by_link_reader import parse_link, read_links
else:
    from app.services.pay_by_link_reader import parse_link, read_links


def sample(**changes):
    return dict({
        "id": str(UUID(int=1)), "type": "SINGLE", "status": "ACTIVE",
        "expiration_time": "2027-01-15T23:59:59Z",
        "communication_channels": ["SMS"],
        "payment": {"methods": ["MBW", "MB"], "single": {"requested_amount": "5.00"}},
        "customer": {"name": "PRIVATE"}, "url": "PRIVATE",
    }, **changes)


def page(items, cursor=None):
    return {"metadata": {"next_cursor": cursor}, "data": items}


class TestLinks(unittest.TestCase):
    def test_active(self):
        r = parse_link(sample())
        self.assertEqual(r.next_check, "WAIT_FOR_PAYMENT_ID")
        self.assertIsNone(r.payment_id)
        self.assertEqual(str(r.amount), "5.00")
        self.assertEqual(r.methods, ("MBW", "MB"))
        self.assertEqual(r.channels, ("SMS",))
        self.assertNotIn("PRIVATE", repr(r))

    def test_finalized_no_id(self):
        self.assertEqual(parse_link(sample(status="FINALIZED")).next_check, "REVIEW")

    def test_separate_ids(self):
        row = sample(status="FINALIZED")
        row["payment"]["id"] = str(UUID(int=2))
        r = parse_link(row)
        self.assertNotEqual(r.link_id, r.payment_id)
        self.assertEqual(r.next_check, "CHECK_PAYMENT")

    def test_closed(self):
        for state in ("EXPIRED", "CANCELLED"):
            self.assertEqual(parse_link(sample(status=state)).next_check, "CLOSED_WITHOUT_PAYMENT_ID")

    def test_unknown(self):
        self.assertEqual(parse_link(sample(status="PAID")).next_check, "REVIEW")

    def test_timezone(self):
        self.assertEqual(parse_link(sample(expiration_time="2027-01-16T00:59:59+01:00")), parse_link(sample()))

    def test_invalid(self):
        for row in (sample(id=""), sample(type="OTHER"), sample(expiration_time="2027-01-15"), {}):
            self.assertRaises(ValueError, parse_link, row)

    def test_amount(self):
        for amount in ("NaN", "5.001", "-1", "0"):
            row = sample()
            row["payment"]["single"]["requested_amount"] = amount
            self.assertRaises(ValueError, parse_link, row)

    def test_pages(self):
        calls = []
        def fetch(query):
            calls.append(query)
            if len(calls) == 1:
                return page([sample()], "abc")
            return page([sample(), sample(id=str(UUID(int=3)))], "")
        self.assertEqual(len(read_links(fetch)), 2)
        self.assertEqual(calls, [{"limit": 25}, {"limit": 25, "cursor": "abc"}])

    def test_cursor_loop(self):
        self.assertRaises(ValueError, read_links, lambda q: page([], "abc"))

    def test_conflict(self):
        self.assertRaises(ValueError, read_links, lambda q: page([sample(), sample(status="FINALIZED")]))

    def test_missing_cursor(self):
        self.assertRaises(ValueError, read_links, lambda q: {"data": []})


if __name__ == "__main__":
    unittest.main()
