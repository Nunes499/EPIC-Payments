"""Offline cross-session tests. No app bootstrap, network or real database."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from types import ModuleType

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

package = ModuleType("epic_isolated_links")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "app/services")]
sys.modules[package.__name__] = package
from epic_isolated_links import pay_by_link_shared as service

ORDER = dict(name="Teste", member="A200", amount="5,00 €", methods=["MB","MBW"],
             phone="910000000", country="PT", description="Teste", expires="2035-01-15")
CFG = dict(EASYPAY_ACCOUNT_ID="account", EASYPAY_API_KEY="dummy",
           EASYPAY_API_URL="https://api.prod.easypay.pt/2.0")


class Shared(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        self.addCleanup(self.engine.dispose)
        service.meta.create_all(self.engine)
        self.user = SimpleNamespace(id=1, name="Ana", role="admin", is_active=True)
        mock = patch.object(service.api,"create")
        self.send = mock.start()
        self.addCleanup(mock.stop)
        self.send.side_effect = lambda *a, **k: (200,dict(created=True,sms=True,provider_id="private"))

    def call(self, body, session="local", live=True):
        with Session(self.engine) as db:
            return service.execute(db,self.user,session,body,CFG,live)

    def prepare(self, member="A200"):
        code, result = self.call(dict(prepare=dict(ORDER,member=member)))
        self.assertEqual(code,200)
        return dict(token=result["token"],review=result["review"],confirm=True)

    def test_permissions(self):
        u = self.user
        self.assertFalse(service.allowed(u,"off","1"))
        self.assertTrue(service.allowed(u,"live",""))
        u.role = "collaborator"
        self.assertFalse(service.allowed(u,"live","11,2"))
        self.assertTrue(service.allowed(u,"live","11, 1"))
        u.is_active = False
        self.assertFalse(service.allowed(u,"live","1"))

    def test_all_active_staff(self):
        u = self.user
        for role in ("admin", "collaborator"):
            u.role = role
            u.is_active = True
            for mode in ("preview", "live"):
                self.assertTrue(service.allowed(u, mode, "all"))
            self.assertFalse(service.allowed(u, "off", "all"))
            u.is_active = False
            self.assertFalse(service.allowed(u, "live", "all"))
        u.is_active = True
        u.role = "guest"
        self.assertFalse(service.allowed(u, "live", "all"))
        u.role = "collaborator"
        for ids in ("", "all,2", "2"):
            self.assertFalse(service.allowed(u, "live", ids))

    def test_identity(self):
        request = self.prepare()
        self.assertEqual(self.call(request,"other")[0],403)
        self.assertEqual(self.call(dict(request,confirm=False))[0],403)
        self.assertEqual(self.call(dict(request,review=dict(ORDER,amount="10")))[0],403)
        self.user.id=2
        self.assertEqual(self.call(request)[0],403)
        self.send.assert_not_called()

    def test_shared_last_ten(self):
        for i in range(12):
            self.assertEqual(self.call(self.prepare(str(i)))[0],200)
        self.user.id = 3
        _, result = self.call(dict(recent=True),"another")
        self.assertEqual([x["member"] for x in result["items"]], list(map(str,range(11,1,-1))))
        self.assertEqual(result["items"][0]["operator"],"Ana")
        for value in ("private","910000000","dummy"):
            self.assertNotIn(value,str(result))
        with Session(self.engine) as db:
            self.assertEqual(len(db.scalars(select(service.links.c.id)).all()),12)

    def test_no_replay(self):
        request = self.prepare()
        self.assertEqual(self.call(request)[0],200)
        self.assertEqual(self.call(request)[0],403)
        self.user.id=2
        self.assertEqual(self.call(self.prepare())[0],409)
        self.send.assert_called_once()

    def test_timeout(self):
        self.send.side_effect = TimeoutError
        self.assertEqual(self.call(self.prepare())[0],502)
        self.assertEqual(self.call(self.prepare())[0],409)
        self.send.assert_called_once()

    def test_preview(self):
        self.assertEqual(self.call(dict(prepare=ORDER),live=False)[1]["mode"],"simulation")
        self.assertEqual(self.call(self.prepare(),live=False)[0],403)
        self.send.assert_not_called()

    def test_expired(self):
        request = self.prepare()
        with patch.object(service.time,"time",return_value=2100000000):
            self.assertEqual(self.call(request)[0],403)
        self.send.assert_not_called()


if __name__ == "__main__":
    unittest.main()
