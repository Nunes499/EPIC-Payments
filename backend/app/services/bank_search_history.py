"""Complete bank holder history, without changing source movements."""

import hashlib
import json

from datetime import date
from decimal import Decimal

from app.services.bank_reason_codes import (
    BANK_REASON_CODES,
    UNKNOWN_REASON_DESCRIPTION,
    get_reason_description,
)

from app.services.bank_search_candidates import (
    candidate_id,
    movement_identity,
)

from app.services.bank_search_index import (
    iter_index_identities,
    raw_identity,
)

from app.services.bank_search_association import (
    resolve_holder_identities,
)


HISTORY_PAGE_SIZE = 400
HISTORY_IDENTITY_BATCH = 20
ALLOWED_MONTHS = {3, 6, 12, 24, 36}


def iter_history_rows(
    read_rows,
    *,
    identities,
    start_date,
    end_date,
):
    identities = list(dict.fromkeys(identities))

    for start in range(
        0,
        len(identities),
        HISTORY_IDENTITY_BATCH,
    ):
        batch = identities[
            start:start + HISTORY_IDENTITY_BATCH
        ]

        conditions = " OR ".join(
            """
            (
                m.member_reference = ?
                AND m.holder_name = ?
                AND COALESCE(m.iban, '') = ?
            )
            """
            for _ in batch
        )

        identity_params = [
            value
            for identity in batch
            for value in identity
        ]

        cursor = 0

        while True:
            sql = """
                SELECT
                    m.*,
                    f.filename,
                    f.file_type,
                    f.stored_category,
                    f.message_id,
                    f.original_message_id,
                    f.recovery_part,
                    f.related_file_id
                FROM bank_index_movements m
                JOIN bank_index_files f
                  ON f.file_id = m.file_id
                WHERE m.document_date >= ?
                  AND m.document_date <= ?
                  AND m.id > ?
                  AND f.index_error IS NULL
                  AND (
            """ + conditions + """
                  )
                ORDER BY m.id
                LIMIT ?
            """

            params = [
                start_date.isoformat(),
                end_date.isoformat(),
                cursor,
                *identity_params,
                HISTORY_PAGE_SIZE,
            ]

            rows = read_rows(sql, params)

            if not rows:
                break

            yield from rows

            if len(rows) < HISTORY_PAGE_SIZE:
                break

            cursor = int(rows[-1]["id"])


def event_type(role):
    if role == "returned":
        return "returned"

    if role.startswith("recovery_"):
        return "recovery"

    return "normal"


def event_identity(row):
    return movement_identity(row)


def document_from_row(row):
    file_id = int(row["file_id"])

    return {
        "file_id": file_id,
        "filename": str(
            row.get("filename") or ""
        ),
        "file_type": str(
            row.get("file_type") or ""
        ),
        "file_category": str(
            row.get("inferred_role")
            or row.get("stored_category")
            or "normal"
        ),
        "download_url": (
            f"/files/{file_id}/download"
        ),
    }


def reason_description_for_row(row):
    """Resolve descriptions without changing indexed movements."""
    code = str(row.get("reason_code") or "").strip().upper()
    file_type = str(row.get("file_type") or "").strip().lower()
    stored = str(row.get("reason_description") or "")

    # Preserve a meaningful description from the original PDF.
    if (
        file_type == "pdf"
        and stored.strip()
        and stored.strip() != UNKNOWN_REASON_DESCRIPTION
    ):
        return 3, stored

    # XML descriptions always use the current dictionary.
    if code in BANK_REASON_CODES:
        return 2, get_reason_description(code)

    # Preserve original descriptions from other supported sources.
    if (
        file_type != "xml"
        and stored.strip()
        and stored.strip() != UNKNOWN_REASON_DESCRIPTION
    ):
        return 2, stored

    return 1, UNKNOWN_REASON_DESCRIPTION


def make_event(row):
    role = str(
        row.get("inferred_role") or "normal"
    )

    recovery_part = (
        1 if role == "recovery_initial"
        else 2 if role == "recovery_return"
        else None
    )

    key = json.dumps(
        event_identity(row),
        ensure_ascii=True,
        separators=(",", ":"),
    )

    return {
        "event_id": hashlib.sha256(
            key.encode("utf-8")
        ).hexdigest()[:32],

        "event_date": date.fromisoformat(
            row["document_date"][:10]
        ),

        "movement_date": row.get("movement_date"),

        "event_type": event_type(role),

        "bank_reference_code": (
            row.get("member_reference") or ""
        ),

        "holder_name": row.get("holder_name") or "",

        "iban": row.get("iban") or None,

        "amount": Decimal(
            str(row.get("amount") or "0")
        ),

        "reason_code": str(
            row.get("reason_code") or ""
        ).upper(),

        "reason_description": (
            reason_description_for_row(row)[1]
        ),

        "collection_reference": (
            row.get("collection_reference")
        ),

        "message_id": row.get("message_id"),

        "original_message_id": (
            row.get("original_message_id")
        ),

        "recovery_part": recovery_part,

        "related_file_id": (
            row.get("related_file_id")
        ),

        "documents": [
            document_from_row(row)
        ],
    }


def build_history_events(rows):
    events = {}
    description_priorities = {}

    for row in rows:
        key = event_identity(row)
        current = events.get(key)

        priority, description = reason_description_for_row(row)

        if current is None:
            events[key] = make_event(row)
            description_priorities[key] = priority
            continue

        # PDF descriptions take precedence regardless of row order.
        if priority > description_priorities[key]:
            current["reason_description"] = description
            description_priorities[key] = priority

        document = document_from_row(row)

        existing_ids = {
            item["file_id"]
            for item in current["documents"]
        }

        if document["file_id"] not in existing_ids:
            current["documents"].append(document)

        # Complete missing metadata without replacing
        # the original movement information.
        for field in [
            "message_id",
            "original_message_id",
            "related_file_id",
        ]:
            if not current.get(field) and row.get(field):
                current[field] = row[field]

    return sorted(
        events.values(),
        key=lambda item: (
            item["event_date"],
            item["collection_reference"] or "",
            item["event_id"],
        ),
        reverse=True,
    )


def get_complete_holder_history(
    read_rows,
    *,
    selected_candidate_id,
    catalog_start_date,
    start_date,
    end_date,
    months,
    confirmed_candidate_ids=(),
    holder_name=None,
):
    if months not in ALLOWED_MONTHS:
        raise ValueError("Periodo invalido.")

    if not (
        catalog_start_date <= start_date <= end_date
    ):
        raise ValueError("Datas invalidas.")

    catalog = list(
        iter_index_identities(
            read_rows,
            start_date=catalog_start_date,
            end_date=end_date,
            holder_name=holder_name,
        )
    )

    resolution = resolve_holder_identities(
        catalog,
        selected_candidate_id,
    )

    selected = next(
        item
        for item in resolution["associated_candidates"]
        if item["candidate_id"] == selected_candidate_id
    )

    identities = set(
        resolution["identities"]
    )

    associated = list(
        resolution["associated_candidates"]
    )

    pending = {
        item["candidate_id"]: item
        for item in resolution["pending_candidates"]
    }

    confirmed = set(
        confirmed_candidate_ids or ()
    )

    # Only candidates identified as pending can be
    # manually included. Never accept arbitrary IDs.
    if not confirmed.issubset(pending):
        raise ValueError(
            "Associacao manual invalida."
        )

    for row in catalog:
        key = candidate_id(row)

        if key in confirmed:
            identities.add(raw_identity(row))

    for key in sorted(confirmed):
        item = pending.pop(key)

        associated.append({
            **item,
            "association_reason": (
                "manual_confirmation"
            ),
        })

    events = build_history_events(
        iter_history_rows(
            read_rows,
            identities=sorted(identities),
            start_date=start_date,
            end_date=end_date,
        )
    )

    codes = sorted({
        item["bank_reference_code"]
        for item in associated
    })

    ibans = sorted({
        item["iban"]
        for item in associated
        if item.get("iban")
    })

    return {
        "candidate_id": selected_candidate_id,

        "bank_reference_code": (
            selected["bank_reference_code"]
        ),

        "holder_name": selected["holder_name"],

        "iban": selected["iban"],

        "months": months,

        "start_date": start_date,

        "end_date": end_date,

        "associated_candidates": associated,

        "pending_candidates": list(
            pending.values()
        ),

        "associated_codes": codes,

        "associated_ibans": ibans,

        "events": events,
    }
