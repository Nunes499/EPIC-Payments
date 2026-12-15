"""
EPIC Payments - Bank Search V2 regression tests.

Standalone integration test using fictional records,
an in-memory SQLite database and simulated authentication.

No production databases or external services are used.

Run:
    python -B backend/tests/run_bank_search_v2_regression.py
"""

from pathlib import Path
import sys
import types
import importlib
import sqlite3
import asyncio
import json
import time

from datetime import date, timedelta

# Run from any working directory.
import os

PROJECT_ROOT = Path(__file__).resolve().parents[2]

os.chdir(PROJECT_ROOT)

sys.path.insert(0, "backend")

from fastapi import FastAPI

ROOT = Path("backend/app").resolve()

# =====================================================
# ISOLATED APPLICATION PACKAGES
# =====================================================

def package(name, folder):
    module = types.ModuleType(name)
    module.__path__ = [str(folder)]
    sys.modules[name] = module
    return module

package("app", ROOT)

for part in [
    "services", "api", "schemas",
    "crud", "database", "core",
]:
    package("app." + part, ROOT / part)

def fake_module(name, **attributes):
    module = types.ModuleType(name)

    for key, value in attributes.items():
        setattr(module, key, value)

    sys.modules[name] = module
    return module

def blocked(*args, **kwargs):
    raise AssertionError(
        "Real external operation is forbidden."
    )

# =====================================================
# TEMPORARY SQLITE DATABASE
# =====================================================

db = sqlite3.connect(
    ":memory:",
    check_same_thread=False,
)

db.row_factory = sqlite3.Row

metrics = {
    "queries": 0,
    "returned_rows": 0,
    "sync_calls": 0,
}

def read_rows(sql, params=None):
    assert sql.lstrip().upper().startswith("SELECT")

    rows = [
        dict(row)
        for row in db.execute(
            sql, params or []
        ).fetchall()
    ]

    metrics["queries"] += 1
    metrics["returned_rows"] += len(rows)

    return rows

def create_schema(sql, params=None):
    assert sql.lstrip().upper().startswith("CREATE")

    db.execute(sql, params or [])

fake_module(
    "app.services.d1_service",
    execute_d1_query=create_schema,
    get_d1_rows=read_rows,
)

fake_module(
    "app.services.calendar_service",
    **{
        name: blocked
        for name in [
            "extract_pdf_metadata",
            "extract_pdf_rows",
            "get_calendar_file_contents",
            "process_calendar_file",
            "process_recovery_consolidation",
            "remove_calendar_file",
            "save_calendar_file",
        ]
    }
)

fake_module(
    "app.crud.calendar_file",
    **{
        name: blocked
        for name in [
            "get_files_between_dates",
            "get_calendar_file_by_id",
            "get_files_by_date",
            "get_year_summary",
        ]
    }
)

# =====================================================
# AUTHENTICATION WITH FICTIONAL USERS
# =====================================================

class User:
    def __init__(self, active=True):
        self.id = 1
        self.is_active = active
        self.role = "admin"

fake_module("app.models", User=User)

fake_db = object()

fake_module(
    "app.database.session",
    get_db=lambda: fake_db,
)

def decode_token(token):
    if token == "test-active":
        return {"sub": "1"}

    if token == "test-inactive":
        return {"sub": "2"}

    return None

fake_module(
    "app.core.security",
    decode_access_token=decode_token,
)

fake_module(
    "app.crud.user",
    get_user_by_id=lambda session, user_id:
        User(active=user_id == 1),
)

# =====================================================
# LOAD REAL APPLICATION MODULES
# =====================================================

legacy = importlib.import_module(
    "app.services.bank_search_service"
)

# Use the actual index schema in local SQLite.
legacy.ensure_bank_index_schema()

# Block index writes after schema creation.
legacy.execute_d1_query = blocked

sys.modules[
    "app.services.d1_service"
].execute_d1_query = blocked

def fake_sync(session):
    assert session is fake_db
    metrics["sync_calls"] += 1
    return {}

legacy.sync_bank_index = fake_sync

api = importlib.import_module(
    "app.api.files"
)

app = FastAPI()
app.include_router(api.router)

paths = app.openapi()["paths"]

assert "post" in paths["/files/bank-search-v2"]
assert "post" in paths["/files/bank-history-v2"]

assert "get" in paths["/files/bank-search"]
assert "get" in paths["/files/bank-history"]

# =====================================================
# FICTIONAL BANK RECORDS
# =====================================================

today = date.today()

iban1 = "PT50123456789123456789123"
iban2 = "PT50987654321987654321987"

for file_id, file_type in [
    (1, "pdf"),
    (2, "xml"),
]:
    db.execute("""
        INSERT INTO bank_index_files (
            file_id,
            calendar_date,
            document_date,
            filename,
            file_type,
            stored_category,
            inferred_role,
            indexed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, [
        file_id,
        today.isoformat(),
        today.isoformat(),
        "teste." + file_type,
        file_type,
        "normal",
        "normal",
        today.isoformat(),
    ])

def make_row(
    code,
    days,
    batch,
    reference,
    *,
    name="TITULAR TESTE",
    iban=iban1,
    role="normal",
    reason="0000",
    file_id=1,
    stored_description=None,
):
    day = (
        today - timedelta(days=days)
    ).isoformat()

    return (
        file_id,
        day,
        day,
        batch,
        role,
        code,
        legacy._normalize_reference(code),
        name,
        legacy._normalize_text(name),
        iban,
        "44.90",
        reason,
        (
            legacy.get_reason_description(reason)
            if stored_description is None
            else stored_description
        ),
        str(reference),
        int(reference),
    )

insert_sql = """
    INSERT INTO bank_index_movements (
        file_id,
        document_date,
        movement_date,
        logical_batch_id,
        inferred_role,
        member_reference,
        member_reference_norm,
        holder_name,
        holder_name_norm,
        iban,
        amount,
        reason_code,
        reason_description,
        collection_reference,
        sequence_no
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""

def add(*args, **kwargs):
    db.execute(
        insert_sql,
        make_row(*args, **kwargs),
    )

add("B214741", 120, "SET", 1)
from app.services.bank_reason_codes import (
    UNKNOWN_REASON_DESCRIPTION,
)

add(
    "B214741", 70, "OUT", 1,
    reason="MD01",
    file_id=2,
    stored_description=UNKNOWN_REASON_DESCRIPTION,
)

add(
    "C214741", 38, "NOV", 1,
    reason="MD01",
    stored_description="Descricao original do banco para MD01.",
)
add("D214741", 8, "DEZ", 1)

# Same movement in PDF and XML.
add(
    "C214741", 38, "NOV", 1,
    reason="MD01",
    file_id=2,
    stored_description=UNKNOWN_REASON_DESCRIPTION,
)

# Same holder, another IBAN.
add(
    "C214741", 38, "NOV", 2,
    reason="MD01",
    iban=iban2,
)

add(
    "D214741", 7, "DEZ", 1,
    role="returned",
    reason="MD06",
    file_id=2,
    stored_description=UNKNOWN_REASON_DESCRIPTION,
)

add(
    "D214741", 6, "REC", 1,
    role="recovery_initial",
)

# Pending association.
add("9214741", 8, "DEZ", 2, iban=None)

# Unrelated holder sharing the IBAN.
add(
    "A214741", 8, "DEZ", 3,
    name="OUTRO TITULAR",
)

# Similar code, not automatically associated.
add("214742", 8, "DEZ", 4)

# Exact reference belonging to another holder.
add(
    "214741", 8, "DEZ", 5,
    name="TITULAR DIFERENTE",
)

# More relevant candidates for pagination.
for index, code in enumerate([
    "214740", "214743", "214744",
    "214745", "214746", "214747",
    "214748", "214749",
], 20):
    add(
        code, 8, "DEZ", index,
        name="CANDIDATO " + str(index),
    )

db.commit()

# =====================================================
# HTTP REQUESTS WITHOUT NETWORK OR UVICORN
# =====================================================

async def asgi_request(
    path,
    payload=None,
    token="test-active",
    method="POST",
    query_string=b"",
):
    body = json.dumps(
        payload or {}
    ).encode("utf-8")

    headers = [
        (b"host", b"testserver"),
        (b"content-type", b"application/json"),
    ]

    if token is not None:
        headers.append((
            b"authorization",
            ("Bearer " + token).encode(),
        ))

    scope = {
        "type": "http",
        "asgi": {
            "version": "3.0",
            "spec_version": "2.3",
        },
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": query_string,
        "root_path": "",
        "headers": headers,
        "client": ("127.0.0.1", 12345),
        "server": ("testserver", 80),
        "state": {},
    }

    received = False
    messages = []

    async def receive():
        nonlocal received

        if not received:
            received = True
            return {
                "type": "http.request",
                "body": body,
                "more_body": False,
            }

        await asyncio.Event().wait()

    async def send(message):
        messages.append(message)

    await app(scope, receive, send)

    status = next(
        message["status"]
        for message in messages
        if message["type"] ==
            "http.response.start"
    )

    raw = b"".join(
        message.get("body", b"")
        for message in messages
        if message["type"] ==
            "http.response.body"
    )

    return status, json.loads(raw)

def request(path, payload=None, expected=200, **kwargs):
    status, data = asyncio.run(
        asgi_request(
            path,
            payload,
            **kwargs,
        )
    )

    assert status == expected, (
        path, status, expected, data
    )

    return data

def search(expected=200, **fields):
    return request(
        "/files/bank-search-v2",
        fields,
        expected=expected,
    )

def history(candidate_id, months=6, confirmed=(), holder_name=None):
    return request(
        "/files/bank-history-v2",
        {
            "candidate_id": candidate_id,
            "months": months,
            "holder_name": holder_name,
            "confirmed_candidate_ids":
                list(confirmed),
        },
    )

# =====================================================
# SEARCH TESTS
# =====================================================

by_name = search(name="Titular T\u00easte")

assert by_name["total_candidates"] > 0
assert by_name["candidates"][0]["holder_name"] == (
    "TITULAR TESTE"
)

assert search(
    name="Tituler Teste"
)["total_candidates"] > 0

print("SUCESSO: Pesquisa HTTP por nome.")

first = search(holder_number="214741")

assert len(first["candidates"]) == 6
assert first["total_candidates"] > 6
assert first["has_more"]
assert first["next_offset"] == 6

assert first["candidates"][0][
    "bank_reference_code"
] == "214741"

# Validate every page until all candidates are returned.
seen = set()
page = first
offset = 0

while True:
    candidates = page["candidates"]

    assert 1 <= len(candidates) <= 6

    assert page["total_candidates"] == (
        first["total_candidates"]
    )

    page_ids = {
        item["candidate_id"]
        for item in candidates
    }

    assert len(page_ids) == len(candidates)
    assert seen.isdisjoint(page_ids)

    seen.update(page_ids)

    if not page["has_more"]:
        assert page["next_offset"] is None
        break

    assert len(candidates) == 6
    assert page["next_offset"] == offset + len(candidates)

    offset = page["next_offset"]

    assert offset < first["total_candidates"]

    page = search(
        holder_number="214741",
        offset=offset,
    )

assert len(seen) == first["total_candidates"]

print("SUCESSO: Seis cartoes iniciais.")
print("SUCESSO: Paginacao de seis em seis.")
print("SUCESSO: Todos os candidatos preservados.")
print("SUCESSO: Nenhum candidato duplicado.")

by_code = search(send_code="C214741")

assert by_code["candidates"][0][
    "bank_reference_code"
] == "C214741"

print("SUCESSO: Codigo exato prioritizado.")

by_iban = search(iban=iban1)

assert all(
    item["iban"] == iban1
    for item in by_iban["candidates"]
)

assert search(
    iban="789123"
)["total_candidates"] == by_iban["total_candidates"]

assert search(
    iban="PT50123456789123456789124"
)["total_candidates"] == 0

print("SUCESSO: Pesquisa exata e parcial por IBAN.")

combined = search(
    name="TITULAR TESTE",
    send_code="C214741",
    iban=iban1,
)

selected = combined["candidates"][0]

assert selected["bank_reference_code"] == "C214741"
assert selected["iban"] == iban1

assert all(
    item["holder_name"] == "TITULAR TESTE"
    and item["iban"] == iban1
    for item in combined["candidates"]
)

selected_id = selected["candidate_id"]

print("SUCESSO: Pesquisa combinada validada.")

# =====================================================
# COMPLETE HISTORY TESTS
# =====================================================

result = history(selected_id)

assert set(result["associated_codes"]) == {
    "B214741",
    "C214741",
    "D214741",
}

assert set(result["associated_ibans"]) == {
    iban1,
}

assert len(result["events"]) == 6

assert all(
    event["holder_name"] == "TITULAR TESTE"
    for event in result["events"]
)

duplicates = [
    event
    for event in result["events"]
    if len(event["documents"]) == 2
]

assert len(duplicates) == 1

assert {
    document["file_type"]
    for document in duplicates[0]["documents"]
} == {"pdf", "xml"}

assert {
    event["event_type"]
    for event in result["events"]
} == {
    "normal",
    "returned",
    "recovery",
}

assert any(
    event["reason_code"] == "MD01"
    for event in result["events"]
)

# XML with old descriptions must use the current dictionary.
for code in ("MD01", "MD06"):
    xml_events = [
        event for event in result["events"]
        if event["reason_code"] == code
        and len(event["documents"]) == 1
        and event["documents"][0]["file_type"] == "xml"
    ]

    assert xml_events
    assert all(
        event["reason_description"] ==
        legacy.get_reason_description(code)
        for event in xml_events
    )

assert duplicates[0]["reason_description"] == (
    "Descricao original do banco para MD01."
)

from app.services.bank_search_history import (
    build_history_events,
    reason_description_for_row,
)

# Check PDF priority in both input orders.
pair = [
    dict(row) for row in db.execute("""
        SELECT m.*, f.file_type
        FROM bank_index_movements m
        JOIN bank_index_files f
          ON f.file_id = m.file_id
        WHERE m.logical_batch_id = 'NOV'
          AND m.collection_reference = '1'
    """).fetchall()
]

assert len(pair) == 2

for ordered in (pair, list(reversed(pair))):
    events = build_history_events(ordered)
    assert len(events) == 1
    assert len(events[0]["documents"]) == 2
    assert events[0]["reason_description"] == (
        "Descricao original do banco para MD01."
    )

xml_row = next(
    row for row in pair if row["file_type"] == "xml"
)

pdf_row = next(
    row for row in pair if row["file_type"] == "pdf"
)

# Unknown XML code keeps the warning.
unknown_xml = dict(xml_row, reason_code="ZZ99")

assert reason_description_for_row(unknown_xml)[1] == (
    UNKNOWN_REASON_DESCRIPTION
)

# Unknown PDF code preserves the original description.
unknown_pdf = dict(
    pdf_row,
    reason_code="ZZ99",
    reason_description="Motivo original do banco.",
)

assert reason_description_for_row(unknown_pdf)[1] == (
    "Motivo original do banco."
)

# Missing PDF description falls back to the known dictionary.
empty_pdf = dict(pdf_row, reason_description="")

assert reason_description_for_row(empty_pdf)[1] == (
    legacy.get_reason_description("MD01")
)

# Indexed XML data is not modified.
assert xml_row["reason_description"] == (
    UNKNOWN_REASON_DESCRIPTION
)

print("SUCESSO: Descricoes XML antigas atualizadas.")
print("SUCESSO: Descricoes MD01 e MD06 validadas.")
print("SUCESSO: Prioridade PDF independente da ordem.")
print("SUCESSO: Codigos desconhecidos tratados.")
print("SUCESSO: Dados originais preservados.")

short = history(selected_id, months=3)

assert len(short["events"]) == 5

assert short["associated_codes"] == (
    result["associated_codes"]
)

print("SUCESSO: Historico completo via HTTP.")
print("SUCESSO: Historico automatico limitado ao IBAN selecionado.")
print("SUCESSO: Documentos PDF e XML preservados.")
print("SUCESSO: Titulares distintos separados.")
print("SUCESSO: Periodos e tipos de movimento validados.")

# =====================================================
# MANUAL ASSOCIATIONS
# =====================================================

pending = {
    item["bank_reference_code"]: item["candidate_id"]
    for item in result["pending_candidates"]
}

assert "9214741" in pending
assert "214742" in pending

manual = history(
    selected_id,
    confirmed=[pending["9214741"]],
)

assert len(manual["events"]) == 7
assert "9214741" in manual["associated_codes"]

assert len(history(selected_id)["events"]) == 6

print("SUCESSO: Confirmacao e remocao temporarias.")

other_account = next(
    item
    for item in result["pending_candidates"]
    if item["iban"] == iban2
    and item["bank_reference_code"] == "C214741"
)

confirmed_account = history(
    selected_id,
    confirmed=[other_account["candidate_id"]],
    holder_name="TITULAR TESTE",
)

assert len(confirmed_account["events"]) == 7

assert set(confirmed_account["associated_ibans"]) == {
    iban1,
    iban2,
}

confirmed_both = history(
    selected_id,
    confirmed=[
        other_account["candidate_id"],
        pending["9214741"],
    ],
    holder_name="TITULAR TESTE",
)

assert len(confirmed_both["events"]) == 8

assert len(history(selected_id)["events"]) == 6

print("SUCESSO: Segundo IBAN incluido mediante confirmacao.")
print("SUCESSO: Historico completo recuperado apos confirmacao.")
print("SUCESSO: Associacoes manuais nao persistem.")

# =====================================================
# SECURITY AND VALIDATION
# =====================================================

before = metrics["sync_calls"]

for token in [
    None,
    "invalid-token",
    "test-inactive",
]:
    request(
        "/files/bank-search-v2",
        {"holder_number": "214741"},
        expected=401,
        token=token,
    )

    request(
        "/files/bank-history-v2",
        {"candidate_id": selected_id},
        expected=401,
        token=token,
    )

for fields in [
    {},
    {"name": "A"},
    {"iban": "123"},
    {"holder_number": "ABC"},
    {"send_code": "ABC"},
    {"offset": -1},
]:
    search(expected=422, **fields)

request(
    "/files/bank-history-v2",
    {
        "candidate_id": selected_id,
        "months": 5,
    },
    expected=422,
)

assert metrics["sync_calls"] == before

request(
    "/files/bank-history-v2",
    {"candidate_id": "f" * 32},
    expected=404,
)

request(
    "/files/bank-history-v2",
    {
        "candidate_id": selected_id,
        "confirmed_candidate_ids": ["f" * 32],
    },
    expected=422,
)

print("SUCESSO: Autenticacao e validacoes HTTP.")

# =====================================================
# LEGACY COMPATIBILITY
# =====================================================

old = request(
    "/files/bank-search",
    method="GET",
    query_string=b"q=214741",
)

assert old["candidates"]

print("SUCESSO: Pesquisa antiga continua disponivel.")

# =====================================================
# MOVEMENT COUNT CONSISTENCY
# =====================================================

add(
    "555001", 12, "REUSED-BATCH", 1,
    name="TITULAR CONTAGEM",
)

add(
    "555001", 42, "REUSED-BATCH", 1,
    name="TITULAR CONTAGEM",
)

count_card = search(
    send_code="555001"
)["candidates"][0]

count_history = history(
    count_card["candidate_id"]
)

assert len(count_history["events"]) == 2

count_warning = (
    count_card["movement_count"] !=
    len(count_history["events"])
)

if count_warning:
    print(
        "AVISO: Divergencia de contagem "
        "quando lote e referencia se repetem."
    )

    print(
        "Cartao:", count_card["movement_count"],
        "| Historico:", len(count_history["events"]),
    )
else:
    print("SUCESSO: Contagem consistente.")

# =====================================================
# SYNTHETIC PERFORMANCE TEST
# =====================================================

print("A preparar teste de volume local...")

volume = [
    make_row(
        str(800000 + holder),
        month * 30 + 2,
        "PERF-" + str(month),
        holder + 1,
        name="PERF HOLDER " + str(holder),
        iban=None,
    )
    for month in range(12)
    for holder in range(2500)
]

db.executemany(insert_sql, volume)
db.commit()

print("Movimentos ficticios adicionais:", len(volume))

def benchmark(label, function):
    queries_before = metrics["queries"]
    rows_before = metrics["returned_rows"]

    start = time.perf_counter()

    value = function()

    elapsed = time.perf_counter() - start

    print(
        label,
        "| Segundos:", round(elapsed, 3),
        "| Consultas SQL:",
        metrics["queries"] - queries_before,
        "| Linhas devolvidas:",
        metrics["returned_rows"] - rows_before,
    )

    return value

perf = benchmark(
    "Pesquisa de referencia",
    lambda: search(send_code="800123"),
)

assert perf["candidates"][0][
    "bank_reference_code"
] == "800123"

benchmark(
    "Pesquisa por IBAN",
    lambda: search(iban=iban1),
)

benchmark(
    "Historico de 36 meses",
    lambda: history(selected_id, months=36, holder_name="TITULAR TESTE"),
)

# =====================================================
# OPTIMIZATION REGRESSION TESTS
# =====================================================

before = metrics["queries"]

full_history = history(
    selected_id,
    months=36,
)

full_queries = metrics["queries"] - before

before = metrics["queries"]

optimized_history = history(
    selected_id,
    months=36,
    holder_name="TITULAR TESTE",
)

optimized_queries = metrics["queries"] - before

assert full_history == optimized_history

assert optimized_queries < full_queries

print("SUCESSO: Historico otimizado identico ao completo.")

print(
    "Consultas sem filtro:", full_queries,
    "| Consultas com nome indexado:", optimized_queries,
)

# Wrong holder name cannot open another identity.
request(
    "/files/bank-history-v2",
    {
        "candidate_id": selected_id,
        "holder_name": "OUTRO TITULAR",
    },
    expected=404,
)

# Accents and case must not change holder identification.
assert history(
    selected_id,
    months=36,
    holder_name="Titular T\u00easte",
) == full_history

# Preserve IBAN matching with unusual whitespace.
add(
    "555002",
    1,
    "IBAN-SPACE",
    2,
    name="SPACE TEST",
    iban="PT50\t1234 56789123456789123",
)

add(
    "555003",
    1,
    "IBAN-SPACE",
    3,
    name="SPACE TEST",
    iban="PT50\u00a0123456789123456789123",
)

space_results = search(
    name="SPACE TEST",
    iban=iban1,
)

assert {
    item["bank_reference_code"]
    for item in space_results["candidates"]
} == {"555002", "555003"}

print("SUCESSO: IBAN com diferentes separadores preservados.")
print("SUCESSO: Candidato e nome verificados em conjunto.")
print("SUCESSO: Otimizacao sem perda de movimentos.")

db.close()

print("----------------------------------------")
print("SUCESSO: Testes HTTP integrados concluidos.")
print("SUCESSO: Nenhuma base de dados real consultada.")
print("SUCESSO: Nenhum deploy efetuado.")

if count_warning:
    print("PENDENTE: Corrigir consistencia das contagens.")
else:
    print("SUCESSO: Contagens validadas no teste.")
assert not count_warning, 'Contagem inconsistente.'