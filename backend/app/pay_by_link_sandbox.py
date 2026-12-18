"""Local entry point only. Run uvicorn app.pay_by_link_sandbox:app."""
from datetime import date, datetime, time, timezone
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from app.api.dependencies import require_admin
from app.main import app as standard_app

app = FastAPI(title="EPIC Payments - Sandbox")


class Preview(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    member: str = Field(pattern=r"^[A-Za-z]?[0-9]{1,15}$")
    amount: Decimal = Field(gt=Decimal("0.50"), max_digits=9, decimal_places=2)
    expires: date
    methods: list[Literal["MBW", "MB"]] = Field(min_length=1, max_length=2)
    channel: Literal["NONE", "SMS", "EMAIL", "BOTH"] = "NONE"


@app.post("/sandbox/pay-by-link/preview", dependencies=[Depends(require_admin)])
def preview(data: Preview, response: Response):
    """No personal contacts, external requests or payment records."""
    response.headers["Cache-Control"] = "no-store"
    if len(set(data.methods)) != len(data.methods):
        raise HTTPException(422, "Metodo repetido.")
    deadline = datetime.combine(
        data.expires, time(23, 59, 59), tzinfo=ZoneInfo("Europe/Lisbon")
    )
    if deadline <= datetime.now(timezone.utc):
        raise HTTPException(422, "Validade ultrapassada.")
    channels = {
        "NONE": [], "SMS": ["SMS"], "EMAIL": ["EMAIL"], "BOTH": ["SMS", "EMAIL"]
    }[data.channel]
    amount = format(data.amount, ".2f")
    return {
        "mode": "simulation",
        "member": data.member,
        "type": "SINGLE",
        "amount": amount,
        "methods": data.methods,
        "channels_preview": channels,
        "expiration_time": deadline.isoformat(),
        "link_created": False,
        "sent": False,
        "message_example": (
            f"EPIC Fitness | Mensalidade de {amount.replace('.', ',')} EUR. "
            f"Validade {data.expires:%d/%m/%Y}. [LINK SIMULADO]"
        ),
    }


app.mount("/", standard_app)
