"""Independent matching rules for bank search candidates."""

import re
import unicodedata
from difflib import SequenceMatcher


INITIAL_CANDIDATES = 9
MIN_IBAN_DIGITS = 6


def normalize_name(value):
    text = unicodedata.normalize("NFKD", value or "")
    text = "".join(
        c for c in text
        if not unicodedata.combining(c)
    ).upper()
    return " ".join(
        re.sub(r"[^A-Z0-9]+", " ", text).split()
    )


def normalize_reference(value):
    return re.sub(
        r"\s+", "", (value or "").upper()
    )


def normalize_iban(value):
    return re.sub(
        r"\s+", "", (value or "").upper()
    )


def reference_digits(value):
    value = normalize_reference(value)
    match = re.fullmatch(r"[A-Z]*(\d+)", value)
    return match.group(1) if match else ""


def one_edit_apart(first, second):
    if first == second:
        return True

    if abs(len(first) - len(second)) > 1:
        return False

    if len(first) == len(second):
        differences = [
            i for i in range(len(first))
            if first[i] != second[i]
        ]

        if len(differences) == 1:
            return True

        if len(differences) == 2:
            i, j = differences
            return (
                j == i + 1
                and first[i] == second[j]
                and first[j] == second[i]
            )

        return False

    if len(first) > len(second):
        first, second = second, first

    return any(
        second[:i] + second[i + 1:] == first
        for i in range(len(second))
    )


def match_reference(query, bank_code, exact_code=False):
    query = normalize_reference(query)
    bank_code = normalize_reference(bank_code)

    q = reference_digits(query)
    b = reference_digits(bank_code)

    if not q or not b:
        return None

    if not exact_code and not query.isdigit():
        return None

    if query == bank_code:
        return 1000, "exact_reference"

    if q == b:
        return 970, "alphabetic_variant"

    if b.endswith(q) or q.endswith(b):
        difference = abs(len(q) - len(b))
        score = 920 - min(difference, 20) * 10

        if min(len(q), len(b)) < 4:
            score -= 150

        return score, "numeric_variant"

    # Related numeric suffixes are suggestions only.
    # This score never authorizes holder association.
    if (
        min(len(q), len(b)) > 6
        and q[-6:] == b[-6:]
    ):
        return 800, "numeric_variant"

    if min(len(q), len(b)) >= 4:
        if one_edit_apart(q, b):
            return 750, "similar_reference"

        if q in b or b in q:
            return 700, "partial_reference"

    return None


def match_holder_number(query, bank_code):
    return match_reference(
        query, bank_code, exact_code=False
    )


def match_send_code(query, bank_code):
    return match_reference(
        query, bank_code, exact_code=True
    )


def match_name(query, holder_name):
    q = normalize_name(query)
    name = normalize_name(holder_name)

    if not q or not name or len(q) < 2:
        return None

    if q == name:
        return 1000, "exact_name"

    query_tokens = q.split()
    name_tokens = name.split()

    if all(t in name_tokens for t in query_tokens):
        return 940, "name_tokens"

    if q in name:
        return 920, "partial_name"

    scores = []

    for token in query_tokens:
        best = 0.0

        for candidate in name_tokens:
            if token == candidate:
                best = 1.0
                break

            if candidate.startswith(token):
                best = max(best, 0.92)

            if min(len(token), len(candidate)) >= 4:
                ratio = SequenceMatcher(
                    None, token, candidate
                ).ratio()
                best = max(best, ratio)

        scores.append(best)

    if scores and all(score >= 0.82 for score in scores):
        average = sum(scores) / len(scores)
        return int(820 + average * 80), "similar_name"

    return None


def match_iban(query, iban):
    q = normalize_iban(query)
    value = normalize_iban(iban)

    if not q or not value:
        return None

    if not re.fullmatch(r"[A-Z0-9]+", q):
        return None

    if sum(c.isdigit() for c in q) < MIN_IBAN_DIGITS:
        return None

    if q == value:
        return 1000, "exact_iban"

    if q.startswith("PT") and len(q) >= 25:
        return None

    if q in value:
        return 900, "partial_iban"

    return None


def match_fields(
    row,
    *,
    name="",
    holder_number="",
    send_code="",
    iban=""
):
    checks = [
        (
            name,
            match_name,
            row.get("holder_name")
        ),
        (
            holder_number,
            match_holder_number,
            row.get("member_reference")
        ),
        (
            send_code,
            match_send_code,
            row.get("member_reference")
        ),
        (
            iban,
            match_iban,
            row.get("iban")
        ),
    ]

    results = []

    for query, matcher, value in checks:
        if not (query or "").strip():
            continue

        result = matcher(query, value)

        if result is None:
            return None

        results.append(result)

    return results if results else None
