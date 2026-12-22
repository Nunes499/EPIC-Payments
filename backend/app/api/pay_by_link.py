import os
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from app.api.dependencies import get_current_user, oauth2_scheme
from app.core.config import settings
from app.database.session import get_db
from app.services.link_payments import sync_links
from app.services.pay_by_link_shared import allowed, execute

router = APIRouter()


@router.post("/pay-by-link/sms")
def sms(data: dict, user=Depends(get_current_user), session=Depends(oauth2_scheme), db=Depends(get_db)):
    mode = os.getenv("EPIC_LINK_MODE", "off")
    permitted = allowed(user, mode, os.getenv("EPIC_LINK_USERS", ""))
    if data == {"access": True}:
        code, result = 200, {"allowed": permitted}
    elif not permitted:
        code, result = 403, {}
    else:
        cfg = {"EASYPAY_ACCOUNT_ID":settings.easypay_account_id,
               "EASYPAY_API_KEY":settings.easypay_api_key,
               "EASYPAY_API_URL":settings.easypay_api_url}
        try:
            code, result = execute(db, user, session, data, cfg, mode=="live")
            if result.get("created") and not result.get("historyFailed"):
                try:
                    sync_links(db)
                except SQLAlchemyError:
                    db.rollback()
                    # The SMS request succeeded. The next sync retries only the local projection.
        except SQLAlchemyError:
            db.rollback()
            code, result = 503, {"error":"database"}
    return JSONResponse(result, status_code=code, headers={"Cache-Control":"no-store"})
