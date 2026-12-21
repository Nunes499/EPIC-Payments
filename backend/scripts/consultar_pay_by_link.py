"""Only --consultar-producao enables network access. No login values in output."""
import argparse
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
import sys

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND / "app" / "services"))
from pay_by_link_lookup import lookup_links, LookupError


def main():
    parser = argparse.ArgumentParser(description="Consulta de leitura do link de 5 EUR.")
    parser.add_argument("--consultar-producao", action="store_true", required=True)
    parser.parse_args()
    from dotenv import dotenv_values
    rows = lookup_links(dotenv_values(BACKEND / ".env", interpolate=False),
                        amount=Decimal("5.00"),
                        expires_utc=datetime(2027, 1, 15, 23, 59, 59, tzinfo=timezone.utc))
    print("Consulta GET concluida. Candidatos:", len(rows))
    if len(rows) != 1:
        raise SystemExit("Correspondencia nao unica. Nenhum link selecionado.")
    row = rows[0]
    print("Estado do link:", row.link_status)
    print("Metodos MBW / MB:", [m for m in ("MBW", "MB") if m in row.methods])
    print("Canais declarados:", [c for c in ("SMS", "EMAIL") if c in row.channels])
    print("Seguimento:", row.next_check)
    print("Pagamento e entrega nao verificados.")


if __name__ == "__main__":
    try:
        main()
    except LookupError as error:
        sys.exit(str(error))
    except Exception as error:
        sys.exit("Erro de consulta ou leitura: " + type(error).__name__)
