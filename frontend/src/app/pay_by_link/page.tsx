"use client";

import { useState, type FormEvent } from "react";
import { ShieldCheck, Link2, Smartphone, CheckCircle2, Mail, CreditCard, Wifi, BatteryFull, ChevronLeft, MessageSquare } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import AppLayout from "@/components/layout/AppLayout";
import SmsForm from "./SmsForm";
import LinkStatus from "./LinkStatus";
import s from "./preview.module.css";

const channels = { NONE: "Apenas gerar link", SMS: "SMS", EMAIL: "Email", BOTH: "SMS e email" };

export default function PayByLink() {
  const [demo, setDemo] = useState(false);
  const { user, loading } = useAuth();
  if (loading) return <p>A verificar o acesso…</p>;
  if (process.env.NODE_ENV !== "development" || user?.role !== "admin") {
    return <p>Área indisponível.</p>;
  }
  return <AppLayout hideHeader>
    <div className={s.wrap}>
      <nav className={s.switcher} aria-label="Pay by Link">
        <button aria-pressed={!demo} onClick={() => setDemo(false)}>SMS individual · EasyPay</button>
        <button aria-pressed={demo} onClick={() => setDemo(true)}>Simulador anterior</button>
      </nav>
      <div hidden={demo}><SmsForm /></div>
      {demo && <Simulator />}
    </div>
  </AppLayout>;
}

const initial = {
  name: "", phone: "", email: "", amount: "", expires: "",
  description: "Mensalidade EPIC Fitness", channel: "NONE",
};

function Simulator() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [validated, setValidated] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [tab, setTab] = useState<"SMS" | "EMAIL">("SMS");
  const sms = draft.channel === "SMS" || draft.channel === "BOTH";
  const email = draft.channel === "EMAIL" || draft.channel === "BOTH";

  function change(field: keyof typeof initial, value: string) {
    setDraft(old => ({ ...old, [field]: value }));
    if (field === "channel") setTab(value === "EMAIL" ? "EMAIL" : "SMS");
  }

  function clear() {
    setError("");
    setValidated(false);
  }

  async function simulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    clear();
    const form = new FormData(event.currentTarget);
    const methods = form.getAll("methods").map(String);
    if (!methods.length) return setError("Selecione pelo menos um método de pagamento.");
    const amount = String(form.get("amount")).trim().replace(",", ".");
    if (!/^[0-9]{1,7}([.][0-9]{1,2})?$/.test(amount) || Number(amount) <= 0.5) {
      return setError("Indique um valor superior a 0,50 € com até duas casas decimais.");
    }
    const channel = String(form.get("channel")) as keyof typeof channels;
    if (!draft.name.trim() || !draft.description.trim()) return setError("Preencha o nome e a descrição.");
    const phone = draft.phone.replace(/[ ().-]/g, "");
    if ((sms || draft.phone.trim()) && !/^(?:[+]351|00351|351)?9[0-9]{8}$/.test(phone)) {
      return setError("Indique um telemóvel português com 9 algarismos, com ou sem +351.");
    }
    // Contacts and free text stay in the browser. Only the original sandbox fields leave it.
    setBusy(true);
    try {
      const response = await fetch("/api/backend/sandbox/pay-by-link/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ member: String(form.get("member")).trim(), amount,
          expires: form.get("expires"), methods, channel }),
      });
      if (response.status === 401) return setError("Volte a iniciar sessão no ambiente de testes.");
      if (response.status === 403) return setError("Acesso recusado. Confirme a conta de administrador.");
      if (response.status === 422) return setError("Verifique o número de sócio, o valor e a validade.");
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.mode !== "simulation" || data.sent !== false || data.link_created !== false ||
          typeof data.message_example !== "string") throw new Error();
      setValidated(true);
    } catch {
      setError("Simulador indisponível. Confirme que o backend de testes está ativo.");
    } finally {
      setBusy(false);
    }
  }

  function input(field: keyof typeof initial) {
    return { name: field, value: draft[field],
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => change(field, event.target.value) };
  }

  return <section className={s.wrap}>
    <header className={s.head}>
      <div><small>EPIC Payments / EasyPay</small><h1>Pay by Link</h1>
        <p>Use dados fictícios. Nenhum link, cobrança ou envio real.</p>
      </div>
      <strong><ShieldCheck size={18}/> Modo de testes</strong>
    </header>
    <LinkStatus />
    <div className={s.grid}>
      <form className={s.card} autoComplete="off" onSubmit={simulate} onChange={clear}
        onReset={() => { clear(); setDraft(initial); setTab("SMS"); }}>
        <small>Dados do cliente</small><h2>Simular pagamento</h2>
        <fieldset disabled={busy} className={s.fields}>
          <label>N.º de sócio<input name="member" required pattern="[A-Za-z]?[0-9]{1,15}" placeholder="A200" maxLength={16}/></label>
          <label>Nome do cliente<input {...input("name")} required placeholder="Nome completo" maxLength={100}/></label>
          <label>Telemóvel{!sms && " (opcional)"}<input {...input("phone")} type="tel" required={sms} placeholder="+351 9XX XXX XXX" maxLength={24}/></label>
          <label>Email{!email && " (opcional)"}<input {...input("email")} type="email" required={email} placeholder="socio@example.com" maxLength={254}/></label>
          <label>Valor (€)<input {...input("amount")} required inputMode="decimal" placeholder="5,00"/></label>
          <label>Válido até<input {...input("expires")} type="date" required max="2037-12-31"/></label>
          <label className={s.wide}>Descrição do pagamento<input {...input("description")} required maxLength={120}/></label>
        </fieldset>
        <fieldset disabled={busy} className={s.options}>
          <legend>Métodos disponíveis para o sócio</legend>
          <label><input type="checkbox" name="methods" value="MBW" defaultChecked/> MB WAY</label>
          <label><input type="checkbox" name="methods" value="MB" defaultChecked/> Multibanco</label>
        </fieldset>
        <fieldset disabled={busy} className={s.options}>
          <legend>Canal de envio simulado</legend>
          {Object.entries(channels).map(([v, label]) => <label key={v}>
            <input type="radio" name="channel" value={v} checked={draft.channel === v}
              onChange={() => change("channel", v)}/>{label}</label>)}
        </fieldset>
        <div className={s.actions}>
          <button type="submit" disabled={busy}><Link2 size={19}/>{busy ? "A validar…" : "Simular link"}</button>
          <button type="reset" disabled={busy}>Limpar</button>
        </div>
        {error && <p role="alert" className={s.error}>{error}</p>}
        {validated && <div role="status" className={s.ok}><CheckCircle2 size={18}/> Simulação validada · Nenhum link criado ou enviado.</div>}
      </form>
      <aside className={s.side}>
        <small>Pré-visualização</small>
        <div className={s.tabs}>
          <button type="button" aria-pressed={tab === "SMS"} onClick={() => setTab("SMS")}><MessageSquare size={16}/>SMS</button>
          <button type="button" aria-pressed={tab === "EMAIL"} onClick={() => setTab("EMAIL")}><Mail size={16}/>Email</button>
        </div>
        <Phone draft={draft} tab={tab}/>
        <p>Exemplo ilustrativo. {draft.channel === "NONE" ? "Sem envio selecionado." : "Canal escolhido · " + channels[draft.channel as keyof typeof channels]}</p>
      </aside>
    </div>
  </section>;
}

function Phone({ draft, tab }: { draft: typeof initial; tab: "SMS" | "EMAIL" }) {
  const name = draft.name.trim();
  const amount = draft.amount.trim().replace(",", ".");
  const value = /^[0-9]{1,7}([.][0-9]{1,2})?$/.test(amount)
    ? Number(amount).toFixed(2).replace(".", ",") + " €" : "— €";
  const date = draft.expires ? draft.expires.split("-").reverse().join("/") : "dd/mm/aaaa";
  const subject = draft.description.trim() || "Pagamento EPIC Fitness";
  const mail = tab === "EMAIL";
  return <div className={s.phone}>
    <div className={s.bar}>09:41<i/><Wifi size={14}/><BatteryFull size={17}/></div>
    <div className={s.sender}><ChevronLeft size={20}/><b>E</b>EPIC Fitness
      <span>{mail ? draft.email || "Email do sócio" : draft.phone || "Telemóvel do sócio"}</span>
    </div>
    <div className={s.screen}>
      {mail ? <div className={s.letter}>
        <strong>{subject}</strong>
        <p>Olá{name && ", " + name}!</p>
        <p>O seu pedido de pagamento de <b>{value}</b> está disponível até {date} às 23:59.</p>
        <span><CreditCard size={16}/> Ver pagamento</span>
        <p>Obrigado,<br/>Equipa EPIC Fitness</p>
      </div> : <>
        <div className={s.today}><Smartphone size={13}/> SMS · Hoje, 09:41</div>
        <div className={s.bubble}>Olá{name && ", " + name}!<br/>Tem um pedido de pagamento de <b>{value}</b> referente a {subject}.<br/>Válido até {date} às 23:59.<br/><span>Link de pagamento simulado</span></div>
      </>}
    </div>
    <div className={s.home}/>
  </div>;
}
