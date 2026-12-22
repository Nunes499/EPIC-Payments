"""Standalone offline tests. No application startup, credentials or real requests."""
import json
import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace as NS, ModuleType
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine, select, Column, Integer
from sqlalchemy.orm import DeclarativeBase, Session
from fastapi import HTTPException
from fastapi.security import HTTPBasicCredentials

ROOT = Path(__file__).resolve().parents[1]
class Base(DeclarativeBase):
    pass


def modules():
    for path in ("app", "app.models", "app.services", "app.api"):
        mod = ModuleType(path)
        mod.__path__ = [str(ROOT.joinpath(*path.split(".")))]
        sys.modules[path] = mod
    sys.modules["app.database.session"] = NS(Base=Base, get_db=lambda: None)
    sys.modules["app.core.config"] = NS(settings=NS(easypay_account_id="demo",
        easypay_webhook_username="demo", easypay_webhook_password="example"))
    sys.modules["app.api.dependencies"] = NS(get_current_user=lambda: None)
    class User(Base):
        __tablename__ = "users"
        id = Column(Integer, primary_key=True)
    from app.models.payment_reference import PaymentReference
    sys.modules["app.models"].PaymentReference = PaymentReference
    sys.modules["app.models"].User = User
    from app.api import payments
    from app.services import link_payments
    return payments, link_payments, PaymentReference


with patch.dict(sys.modules):
    api, lp, Ref = modules()


class Cases(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, EPIC_LINK_MODE="live")
        env.start()
        self.addCleanup(env.stop)
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        lp.links.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.key, self.pid, self.lid = "EPIC-" + uuid4().hex, str(uuid4()), str(uuid4())
        self.db.execute(lp.links.insert().values(status="created",owner=1,scope=lp.scope(),
            provider_id=self.lid,payment_key=self.key,created=datetime.now(timezone.utc).isoformat(),
            summary=json.dumps(dict(member="A200",name="Demo",amount="5.00",
                                    operator="Demo",expires="2035-01-21"))))
        self.db.commit()
        self.link = dict(type="SINGLE",status="FINALIZED",id=self.lid,
            payment=dict(single=dict(requested_amount="5.00"),capture=dict(key=self.key),id=self.pid))
        self.single = dict(id=self.pid,value=5,currency="EUR",payment_status="pending",
                           method=dict(type="MB",entity="12345",reference="123456789"))
        for obj, attr, result in [(lp,"fetch_link",self.link),(lp.ep,"get_single_payment",self.single)]:
            mock = patch.object(obj,attr,return_value=result)
            mock.start()
            self.addCleanup(mock.stop)

    def notify(self, password="example", key=None):
        return api.easypay_transaction_webhook(
            api.EasypayTransactionWebhook(id=self.pid,transaction={"key":self.key if key is None else key}),
            HTTPBasicCredentials(username="demo",password=password), self.db)

    def rows(self):
        return api.list_payments(current_user=None,db=self.db)

    def test_existing_and_replay(self):
        self.assertEqual(self.rows()[0].display_status,"pending")
        self.assertEqual(self.notify().payment_status,"pending")
        self.assertEqual(self.rows()[0].reference,"123456789")
        self.single.update(payment_status="paid",paid_at="2026-12-22T20:00:00Z")
        self.assertEqual(self.notify().payment_status,"paid")
        self.assertEqual(self.notify(key="").payment_status,"paid")
        self.assertEqual(len(self.rows()),1)
        self.assertIsNotNone(self.rows()[0].paid_at)

    def test_mbw(self):
        self.single.update(method=dict(type="MBW"),payment_status="paid")
        self.notify()
        row=self.rows()[0]
        self.assertEqual((row.creation_status,row.reference,row.display_status),("created",None,"paid"))

    def test_unselected(self):
        self.link["payment"].pop("id")
        row=self.rows()[0]
        self.assertEqual(api.refresh_payment(row.id,None,self.db).display_status,"pending")
        self.assertIsNone(self.rows()[0].easypay_id)

    def test_not_trusted(self):
        self.single.update(value=10,payment_status="paid")
        with self.assertRaises(HTTPException) as ctx:
            self.notify()
        self.assertEqual(ctx.exception.status_code,502)
        self.assertEqual(self.rows()[0].display_status,"pending")

    def test_auth(self):
        with self.assertRaises(HTTPException) as ctx:
            self.notify("wrong")
        self.assertEqual(ctx.exception.status_code,401)

    def test_early_payment_id_only(self):
        self.single.update(key=self.key, payment_status="paid")
        self.assertEqual(self.notify(key="").payment_status,"paid")

    def test_wrong_payment(self):
        self.single.update(payment_status="paid")
        self.link["payment"]["id"]=str(uuid4())
        with self.assertRaises(HTTPException):
            self.notify()
        self.assertEqual(self.rows()[0].display_status,"pending")

    def test_unrelated_account(self):
        with patch.object(lp.settings, "easypay_account_id", "another"):
            self.assertEqual(self.rows(), [])

    def test_delayed_link(self):
        self.link["payment"].pop("id")
        self.single.update(key="other",payment_status="paid")
        with self.assertRaises(HTTPException):
            self.notify()
        self.assertEqual(self.rows()[0].display_status,"pending")
        self.single.update(key=self.key)
        self.assertEqual(self.notify().payment_status,"paid")

    def test_batch(self):
        res=api.refresh_pending(None,self.db)
        self.assertEqual((res.checked,res.updated,res.failed),(1,1,0))
        self.assertEqual(self.rows()[0].entity,"12345")

    def test_classic(self):
        self.db.add(Ref(member_name="Classic",member_number="123",operation_key="classic",
            creation_status="created",value=10,easypay_id=self.pid))
        self.db.commit()
        with patch.object(api,"get_single_payment",return_value={"payment_status":"paid"}):
            self.assertEqual(self.notify(key="classic").payment_status,"paid")
        self.assertEqual(len(self.rows()),2)


if __name__ == "__main__":
    unittest.main()
