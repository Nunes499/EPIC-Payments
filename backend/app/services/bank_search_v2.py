"""Integration layer for bank search v2."""

import re
from datetime import date

from fastapi import HTTPException

from app.services.bank_search_service import (
    MAX_SEARCH_MONTHS,
    _subtract_months,
    sync_bank_index,
)

from app.services.d1_service import get_d1_rows

from app.services.bank_search_index import (
    validate_search_fields,
    search_index_candidates,
)

from app.services.bank_search_history import (
    ALLOWED_MONTHS,
    get_complete_holder_history,
)


def search_bank_candidates_v2(
    db,
    *,
    name="",
    holder_number="",
    send_code="",
    iban="",
    offset=0,
):
    try:
        fields = validate_search_fields(
            name=name,
            holder_number=holder_number,
            send_code=send_code,
            iban=iban,
        )

        if not isinstance(offset, int) or offset < 0:
            raise ValueError("Offset invalido.")

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    # Retain the existing incremental index sync.
    sync_bank_index(db)

    today = date.today()

    return search_index_candidates(
        get_d1_rows,
        start_date=_subtract_months(
            today, MAX_SEARCH_MONTHS
        ),
        end_date=today,
        offset=offset,
        **fields,
    )


def get_bank_history_v2(
    db,
    *,
    candidate_id,
    months=3,
    confirmed_candidate_ids=(),
    holder_name=None,
):
    candidate_id = (
        candidate_id or ""
    ).strip()

    confirmed = list(
        confirmed_candidate_ids or ()
    )

    if months not in ALLOWED_MONTHS:
        raise HTTPException(
            status_code=422,
            detail="Periodo invalido.",
        )

    if not re.fullmatch(
        r"[0-9a-f]{32}", candidate_id
    ):
        raise HTTPException(
            status_code=422,
            detail="Candidato invalido.",
        )

    if len(confirmed) > 100 or any(
        not re.fullmatch(r"[0-9a-f]{32}", item)
        for item in confirmed
    ):
        raise HTTPException(
            status_code=422,
            detail="Confirmacoes invalidas.",
        )

    sync_bank_index(db)

    today = date.today()

    try:
        return get_complete_holder_history(
            get_d1_rows,
            selected_candidate_id=candidate_id,

            catalog_start_date=_subtract_months(
                today, MAX_SEARCH_MONTHS
            ),

            start_date=_subtract_months(
                today, months
            ),

            end_date=today,
            months=months,
            confirmed_candidate_ids=confirmed,
            holder_name=holder_name,
        )

    except LookupError as exc:
        if type(exc) is not LookupError:
            raise

        raise HTTPException(
            status_code=404,
            detail="Titular bancario nao encontrado.",
        ) from exc

    except ValueError as exc:
        if str(exc) != "Associacao manual invalida.":
            raise

        raise HTTPException(
            status_code=422,
            detail="Associacao manual invalida.",
        ) from exc
