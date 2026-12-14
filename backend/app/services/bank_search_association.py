"""Conservative association of bank holder identities."""

import re
from itertools import combinations

from app.services.bank_search_matching import (
    normalize_name,
    normalize_reference,
    normalize_iban,
    reference_digits,
)

from app.services.bank_search_candidates import (
    candidate_id,
)

from app.services.bank_search_index import (
    raw_identity,
)


MIN_NUMERIC_SUFFIX = 4
MIN_UNOBSERVED_COMMON_SUFFIX = 6


def common_numeric_suffix(first, second):
    size = 0

    for a, b in zip(
        reversed(first),
        reversed(second),
    ):
        if a != b:
            break

        size += 1

    return first[-size:] if size else ""


def numeric_relationship(
    first,
    second,
    observed_bases=(),
):
    if not first or not second:
        return False

    if first == second:
        return True

    if min(len(first), len(second)) < MIN_NUMERIC_SUFFIX:
        return False

    if first.endswith(second) or second.endswith(first):
        return True

    # A shorter reference actually observed for the
    # same holder and IBAN can connect numeric variants.
    for base in observed_bases:
        if (
            len(base) >= MIN_NUMERIC_SUFFIX
            and first.endswith(base)
            and second.endswith(base)
        ):
            return True

    # Examples: 1200315 and 99200315.
    # Accept only known 1/9 prefix families here.
    suffix = common_numeric_suffix(first, second)

    if len(suffix) < MIN_UNOBSERVED_COMMON_SUFFIX:
        return False

    prefix_a = first[:-len(suffix)]
    prefix_b = second[:-len(suffix)]

    return bool(
        re.fullmatch(r"[19]+", prefix_a)
        and re.fullmatch(r"[19]+", prefix_b)
    )


def possible_relationship(first, second):
    if not first or not second:
        return False

    return (
        first.endswith(second)
        or second.endswith(first)
        or len(
            common_numeric_suffix(first, second)
        ) >= MIN_NUMERIC_SUFFIX
    )


def group_ibans(rows):
    return {
        normalize_iban(row.get("iban"))
        for row in rows
        if normalize_iban(row.get("iban"))
    }


def describe_candidate(row, reason):
    return {
        "candidate_id": candidate_id(row),
        "bank_reference_code": (
            row.get("member_reference") or ""
        ),
        "holder_name": row.get("holder_name") or "",
        "iban": row.get("iban") or None,
        "association_reason": reason,
    }


def resolve_holder_identities(
    identities,
    selected_candidate_id,
):
    rows = list(identities)

    selected = next(
        (
            row
            for row in rows
            if candidate_id(row) == selected_candidate_id
        ),
        None,
    )

    if selected is None:
        raise LookupError(
            "Selected bank candidate not found."
        )

    holder = normalize_name(
        selected.get("holder_name")
    )

    selected_digits = reference_digits(
        selected.get("member_reference")
    )

    def selected_only():
        return {
            "selected_candidate_id": selected_candidate_id,
            "identities": sorted({
                raw_identity(row)
                for row in rows
                if candidate_id(row) == selected_candidate_id
            }),
            "associated_candidates": [
                describe_candidate(
                    selected,
                    "selected_candidate",
                )
            ],
            "pending_candidates": [],
        }

    if not holder or not selected_digits:
        return selected_only()

    # Different normalized names are never merged
    # automatically, even if they share an IBAN.
    same_holder = [
        row
        for row in rows
        if normalize_name(
            row.get("holder_name")
        ) == holder
    ]

    selected_account = normalize_iban(
        selected.get("iban")
    )

    same_account = [
        row
        for row in same_holder
        if (
            candidate_id(row) == selected_candidate_id
            or (
                selected_account
                and normalize_iban(row.get("iban"))
                    == selected_account
            )
        )
    ]

    groups = {}

    for row in same_account:
        digits = reference_digits(
            row.get("member_reference")
        )

        if digits:
            groups.setdefault(
                digits, []
            ).append(row)

    # Same numeric part and same holder name:
    # alphabetic variants, including A-Z.
    group_accounts = {
        digits: group_ibans(items)
        for digits, items in groups.items()
    }

    adjacency = {
        digits: set()
        for digits in groups
    }

    for first, second in combinations(groups, 2):
        shared_accounts = (
            group_accounts[first]
            & group_accounts[second]
        )

        if not shared_accounts:
            continue

        observed_bases = [
            base
            for base in groups
            if shared_accounts & group_accounts[base]
        ]

        if numeric_relationship(
            first,
            second,
            observed_bases,
        ):
            adjacency[first].add(second)
            adjacency[second].add(first)

    # Discover the connected component.
    component = {selected_digits}
    frontier = [selected_digits]

    while frontier:
        current = frontier.pop()

        for other in adjacency[current]:
            if other not in component:
                component.add(other)
                frontier.append(other)

    # Prevent indirect chains from joining identities
    # without sufficient evidence between them.
    fully_connected = all(
        second in adjacency[first]
        for first, second in combinations(component, 2)
    )

    included_groups = (
        component
        if fully_connected
        else {selected_digits}
    )

    included_rows = [
        row
        for digits in sorted(included_groups)
        for row in groups[digits]
    ]

    included_accounts = group_ibans(included_rows)

    associated = {}

    for row in included_rows:
        key = candidate_id(row)
        digits = reference_digits(
            row.get("member_reference")
        )

        if key == selected_candidate_id:
            reason = "selected_candidate"

        elif digits == selected_digits:
            reason = "same_holder_reference"

        else:
            reason = "numeric_variant_shared_iban"

        associated[key] = describe_candidate(
            row,
            reason,
        )

    pending = {}

    for row in same_holder:
        key = candidate_id(row)

        if key in associated:
            continue

        digits = reference_digits(
            row.get("member_reference")
        )

        if not digits:
            continue

        relationship = any(
            possible_relationship(digits, known)
            for known in included_groups
        )

        account = normalize_iban(
            row.get("iban")
        )

        shared_account = bool(
            account and account in included_accounts
        )

        if not relationship and not shared_account:
            continue

        if relationship and not shared_account:
            reason = "possible_variant_different_iban"

        elif digits in component:
            reason = "ambiguous_numeric_chain"

        elif relationship:
            reason = "uncertain_numeric_variant"

        else:
            reason = "same_name_iban_unrelated_reference"

        pending[key] = describe_candidate(
            row,
            reason,
        )

    return {
        "selected_candidate_id": selected_candidate_id,
        "identities": sorted({
            raw_identity(row)
            for row in included_rows
        }),
        "associated_candidates": sorted(
            associated.values(),
            key=lambda row: (
                row["candidate_id"] != selected_candidate_id,
                row["bank_reference_code"],
                row["iban"] or "",
            ),
        ),
        "pending_candidates": sorted(
            pending.values(),
            key=lambda row: (
                row["bank_reference_code"],
                row["iban"] or "",
            ),
        ),
    }
