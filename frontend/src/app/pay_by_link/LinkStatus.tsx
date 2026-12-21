"use client";

import { useState } from "react";
import { RefreshCw, Link2 } from "lucide-react";
import s from "./preview.module.css";

const states = { ACTIVE: "Ativo", EXPIRED: "Expirado", FINALIZED: "Finalizado", CANCELLED: "Cancelado", UNKNOWN: "Desconhecido" };
const checks = {
  WAIT_FOR_PAYMENT_ID: "A aguardar identificador de pagamento",
  CHECK_PAYMENT: "Identificador disponível · Pagamento por verificar",
  CLOSED_WITHOUT_PAYMENT_ID: "Link encerrado sem identificador de pagamento",
  REVIEW: "Verificação manual necessária",
};
type Result = {
  state: keyof typeof states;
  check: keyof typeof checks;
  checked: string;
  methods: string[];
  channels: string[];
};

export default function LinkStatus() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  async function refresh() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    setError("");
    try {
      const r = await fetch("/api/backend/sandbox/pay-by-link/lookup", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: "{}", signal: AbortSignal.timeout(70000),
      });
      if (r.status === 401 || r.status === 403) return setError("Inicie sessão com o administrador de testes.");
      if (r.status === 404) return setError("Sem resultado. Confirme se iniciou o novo painel local.");
      if (r.status === 409) return setError("Vários links correspondem aos critérios. Nenhum foi selecionado.");
      if (r.status === 429) return setError("Consulta em curso. Aguarde antes de tentar novamente.");
      if (!r.ok) throw new Error();
      const data: Result = await r.json();
      if (!Object.hasOwn(states, data.state) || !Object.hasOwn(checks, data.check) ||
          !Number.isFinite(Date.parse(data.checked)) || !Array.isArray(data.methods) ||
          !Array.isArray(data.channels)) throw new Error();
      setResult(data);
    } catch {
      setError("Não foi possível consultar a EasyPay. Verifique o terminal local.");
    } finally { setBusy(false); }
  }
  return <section className={s.reader} aria-label="Consulta do link existente">
    <div className={s.lookup}>
      <div><small>EasyPay · Produção · Só leitura</small>
        <h2><Link2 size={19}/> Link de 5,00 € · Validade 15/01/2027 às 23:59</h2>
      </div>
      <button type="button" disabled={busy} onClick={refresh}>
        <RefreshCw size={16}/>{busy ? "A consultar…" : result ? "Atualizar estado" : "Consultar link"}
      </button>
    </div>
    <div aria-live="polite">
      {error && <p role="alert" className={s.error}>{error}</p>}
      {result && <>
        <dl className={s.facts}>
          <div><dt>Estado do link</dt><dd>{states[result.state]}</dd></div>
          <div><dt>Métodos disponíveis</dt><dd>{[result.methods.includes("MBW") && "MB WAY", result.methods.includes("MB") && "Multibanco"].filter(Boolean).join(" · ") || "—"}</dd></div>
          <div><dt>Canal indicado</dt><dd>{["SMS","EMAIL"].filter(c => result.channels.includes(c)).join(" · ") || "—"}</dd></div>
          <div><dt>Pagamento</dt><dd>{checks[result.check]}</dd></div>
        </dl>
        <p>Consulta de {new Date(result.checked).toLocaleString("pt-PT", {timeZone:"Europe/Lisbon"})} (Lisboa). Pagamento e entrega da mensagem por confirmar.</p>
      </>}
      {!result && !error && <p>Consulta independente dos dados do simulador. Não cria links nem envia mensagens.</p>}
    </div>
  </section>;
}
