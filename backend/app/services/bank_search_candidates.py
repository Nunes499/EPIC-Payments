"""Candidate selection and ranking for bank search."""

import hashlib
import json

from datetime import date
from decimal import Decimal

from app.services.bank_search_matching import (
    INITIAL_CANDIDATES,
    normalize_name,
    normalize_reference,
    normalize_iban,
    match_fields,
)


def candidate_identity(row):
    return (
        normalize_reference(row.get("member_reference")),
        normalize_name(row.get("holder_name")),
        normalize_iban(row.get("iban")),
    )


def candidate_id(row):
    payload = json.dumps(
        candidate_identity(row),
        ensure_ascii=True,
        separators=(",", ":"),
    )

    return hashlib.sha256(
        payload.encode("utf-8")
    ).hexdigest()[:32]


def movement_date(row):
    try:
        return date.fromisoformat(
            str(row.get("document_date") or "")[:10]
        )
    except ValueError:
        return date.min


def movement_identity(row):
    batch = str(
        row.get("logical_batch_id") or ""
    ).strip()

    reference = str(
        row.get("collection_reference") or ""
    ).strip()

    amount = format(
        Decimal(str(row.get("amount") or "0")),
        ".2f",
    )

    fallback = ""

    if not batch or not reference:
        fallback = (
            str(row.get("file_id") or "") + ":" +
            str(
                row.get("sequence_no")
                or row.get("id")
                or ""
            )
        )

    return (
        batch,
        str(row.get("inferred_role") or ""),
        str(row.get("document_date") or ""),
        str(row.get("movement_date") or ""),
        reference,
        *candidate_identity(row),
        amount,
        str(row.get("reason_code") or "").upper(),
        fallback,
    )


def rank_bank_candidates(
    rows,
    *,
    name="",
    holder_number="",
    send_code="",
    iban="",
    offset=0,
):
    if not isinstance(offset, int) or offset < 0:
        raise ValueError("Invalid offset")

    grouped = {}

    for row in rows:
        matches = match_fields(
            row,
            name=name,
            holder_number=holder_number,
            send_code=send_code,
            iban=iban,
        )

        if matches is None:
            continue

        key = candidate_id(row)
        scores = [item[0] for item in matches]
        score = sum(scores) // len(scores)
        exact_count = sum(s == 1000 for s in scores)

        current = grouped.get(key)
        current_date = movement_date(row)

        if current is None:
            current = {
                "candidate_id": key,
                "searched_reference": (
                    holder_number or send_code or None
                ),
                "bank_reference_code": (
                    row.get("member_reference") or ""
                ),
                "holder_name": row.get("holder_name") or "",
                "iban": row.get("iban"),
                "match_type": matches[0][1],
                "match_score": score,
                "_exact_count": exact_count,
                "_date": current_date,
                "_events": set(),
            }

            grouped[key] = current

        current["_events"].add(
            movement_identity(row)
        )

        if current_date > current["_date"]:
            current["_date"] = current_date
            current["bank_reference_code"] = (
                row.get("member_reference") or ""
            )
            current["holder_name"] = (
                row.get("holder_name") or ""
            )
            current["iban"] = row.get("iban")

    for item in grouped.values():
        item["movement_count"] = len(item["_events"])
        item["last_movement_date"] = (
            item["_date"].isoformat()
            if item["_date"] != date.min
            else None
        )

    ordered = sorted(
        grouped.values(),
        key=lambda item: (
            -item["_exact_count"],
            -item["match_score"],
            -item["movement_count"],
            -item["_date"].toordinal(),
            item["candidate_id"],
        ),
    )

    page = ordered[offset:offset + INITIAL_CANDIDATES]

    candidates = [
        {
            key: value
            for key, value in item.items()
            if not key.startswith("_")
        }
        for item in page
    ]

    return {
        "candidates": candidates,
        "total_candidates": len(ordered),
        "has_more": (
            offset + len(page) < len(ordered)
        ),
        "next_offset": (
            offset + len(page)
            if offset + len(page) < len(ordered)
            else None
        ),
    }
