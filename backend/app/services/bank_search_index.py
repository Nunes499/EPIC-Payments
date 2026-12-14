"""Read-only, paginated bank index search."""

import re

from app.services.bank_search_matching import (
    MIN_IBAN_DIGITS,
    normalize_name,
    normalize_reference,
    normalize_iban,
    match_fields,
)

from app.services.bank_search_candidates import (
    rank_bank_candidates,
)


CATALOG_PAGE_SIZE = 1000
MOVEMENT_PAGE_SIZE = 400
IDENTITY_BATCH_SIZE = 20


def validate_search_fields(
    *,
    name="",
    holder_number="",
    send_code="",
    iban=""
):
    fields = {
        "name": (name or "").strip(),
        "holder_number": (holder_number or "").strip(),
        "send_code": (send_code or "").strip(),
        "iban": (iban or "").strip(),
    }

    if not any(fields.values()):
        raise ValueError(
            "Preencha pelo menos um campo de pesquisa."
        )

    if fields["name"]:
        if len(normalize_name(fields["name"])) < 2:
            raise ValueError(
                "Introduza pelo menos 2 caracteres no nome."
            )

    if fields["holder_number"]:
        number = normalize_reference(
            fields["holder_number"]
        )

        if not re.fullmatch(r"[0-9]+", number):
            raise ValueError(
                "O numero do titular deve conter algarismos."
            )

    if fields["send_code"]:
        code = normalize_reference(
            fields["send_code"]
        )

        if not re.fullmatch(r"[A-Z]*[0-9]+", code):
            raise ValueError(
                "Codigo de envio invalido."
            )

    if fields["iban"]:
        value = normalize_iban(fields["iban"])

        if not re.fullmatch(r"[A-Z0-9]+", value):
            raise ValueError("IBAN invalido.")

        if sum(c.isdigit() for c in value) < MIN_IBAN_DIGITS:
            raise ValueError(
                "Introduza pelo menos 6 algarismos do IBAN."
            )

    return fields


def raw_identity(row):
    return (
        row["member_reference"],
        row["holder_name"],
        row.get("iban") or "",
    )


def iter_index_identities(
    read_rows,
    *,
    start_date,
    end_date,
    holder_name=None,
    iban_query=None,
):
    cursor = None

    while True:
        params = [
            start_date.isoformat(),
            end_date.isoformat(),
        ]

        condition = ""

        normalized_holder = normalize_name(
            holder_name
        )

        if normalized_holder:
            condition += """
                AND m.holder_name_norm = ?
            """

            params.append(normalized_holder)

        normalized_iban = normalize_iban(
            iban_query
        )

        if normalized_iban:
            condition += """
                AND m.iban IS NOT NULL
                AND (
                    instr(
                        UPPER(
                            REPLACE(m.iban, ' ', '')
                        ),
                        ?
                    ) > 0
                    OR m.iban GLOB '*[^A-Za-z0-9 ]*'
                    OR instr(m.iban, char(0)) > 0
                )
            """

            params.append(normalized_iban)

        if cursor is not None:
            condition += """
                AND (
                    m.member_reference,
                    m.holder_name,
                    COALESCE(m.iban, '')
                ) > (?, ?, ?)
            """

            params.extend(cursor)

        sql = """
            SELECT DISTINCT
                m.member_reference,
                m.holder_name,
                COALESCE(m.iban, '') AS iban
            FROM bank_index_movements m
            JOIN bank_index_files f
              ON f.file_id = m.file_id
            WHERE m.document_date >= ?
              AND m.document_date <= ?
              AND f.index_error IS NULL
        """ + condition + """
            ORDER BY 1, 2, 3
            LIMIT ?
        """

        params.append(CATALOG_PAGE_SIZE)

        rows = read_rows(sql, params)

        if not rows:
            break

        yield from rows

        if len(rows) < CATALOG_PAGE_SIZE:
            break

        cursor = raw_identity(rows[-1])


def iter_identity_movements(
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
        IDENTITY_BATCH_SIZE
    ):
        batch = identities[
            start:start + IDENTITY_BATCH_SIZE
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
                    m.id,
                    m.file_id,
                    m.document_date,
                    m.movement_date,
                    m.logical_batch_id,
                    m.inferred_role,
                    m.member_reference,
                    m.holder_name,
                    m.iban,
                    m.amount,
                    m.reason_code,
                    m.collection_reference,
                    m.sequence_no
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
                MOVEMENT_PAGE_SIZE,
            ]

            rows = read_rows(sql, params)

            if not rows:
                break

            yield from rows

            if len(rows) < MOVEMENT_PAGE_SIZE:
                break

            cursor = int(rows[-1]["id"])


def search_index_candidates(
    read_rows,
    *,
    start_date,
    end_date,
    name="",
    holder_number="",
    send_code="",
    iban="",
    offset=0,
):
    fields = validate_search_fields(
        name=name,
        holder_number=holder_number,
        send_code=send_code,
        iban=iban,
    )

    if not isinstance(offset, int) or offset < 0:
        raise ValueError("Offset invalido.")

    if start_date > end_date:
        raise ValueError("Periodo invalido.")

    identities = []

    for row in iter_index_identities(
        read_rows,
        start_date=start_date,
        end_date=end_date,
        iban_query=fields["iban"] or None,
    ):
        if match_fields(row, **fields) is not None:
            identities.append(raw_identity(row))

    movements = iter_identity_movements(
        read_rows,
        identities=identities,
        start_date=start_date,
        end_date=end_date,
    )

    return rank_bank_candidates(
        movements,
        **fields,
        offset=offset,
    )
