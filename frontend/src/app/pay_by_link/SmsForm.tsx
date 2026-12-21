"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessageSquare, ShieldCheck, Send } from "lucide-react";
import s from "./preview.module.css";

type Order = { member:string; name:string; phone:string; amount:string; expires:string; description:string; methods:string[] };
type Review = { mode:"simulation"|"live"; review:Order; token?:string };

type Entry = Pick<Order,"member"|"phone"|"amount"|"expires"|"methods"> & { at:string; sms:boolean };
type Index = { countries:Record<string,number>; items:Entry[]|null; live:boolean };
const dateFormat = new Intl.DateTimeFormat("pt-PT", {dateStyle:"short", timeStyle:"short", timeZone:"Europe/Lisbon"});
const names = new Intl.DisplayNames(["pt-PT"], {type:"region"});

export default function SmsForm() {
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const [index, setIndex] = useState<Index>();
  const [unavailable, setUnavailable] = useState(false);
  const [reload, setReload] = useState(0);
  const [region, setRegion] = useState("PT");
  const codes = index?.countries ?? {PT:351};
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/backend/sandbox/pay-by-link/sms", {
      method:"POST", headers:{"Content-Type":"application/json"}, cache:"no-store",
      body:JSON.stringify({recent:true}), signal:controller.signal,
    }).then(async r => {
      if (!r.ok) throw new Error();
      const data:Index = await r.json();
      if (data.countries?.PT !== 351 || !(data.items === null || Array.isArray(data.items))) throw new Error();
      if (!controller.signal.aborted) { setIndex(data); setUnavailable(false); }
    }).catch(() => { if (!controller.signal.aborted) setUnavailable(true); });
    return () => controller.abort();
  }, [reload]);
  const d = review?.review;
  const live = review?.mode === "live";

  async function request(body:object, sending=false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/backend/sandbox/pay-by-link/sms", {
        method:"POST", headers:{"Content-Type":"application/json"}, cache:"no-store",
        body:JSON.stringify(body), signal:AbortSignal.timeout(60000),
      });
      const data = await r.json();
      if (r.status === 401) return setError("Volte a iniciar sessão.");
      if (r.status === 403) return setError("Confirme o acesso de administrador e volte a rever os dados. O código é de utilização única.");
      if (data.error === "duplicate") return setError("Já existe uma tentativa para este sócio, valor e validade neste computador. Consulte a EasyPay antes de repetir.");
      if (data.error === "refused") return setError("Pedido recusado pela EasyPay (HTTP " + Number(data.http) + "). Verifique os dados e a permissão link:create.");
      if (data.error === "busy") return setError("Já existe um pedido em curso.");
      if (data.error === "config") return setError("Verifique a configuração local da EasyPay.");
      if (r.status === 422) return setError("Verifique o sócio, o indicativo e o telemóvel, o valor superior a 0,50 € e a validade.");
      if (!r.ok) throw new Error();
      if (sending) {
        if (data.created !== true) throw new Error();
        setReload(n => n + 1);
        setDone(data.historyFailed ? "Link criado, mas o registo local falhou. Não repita o pedido." : data.sms === true ? "Link criado. A EasyPay indicou SMS como canal. Entrega e pagamento por confirmar." :
          "Link criado. A EasyPay não confirmou o canal SMS. Verifique o backoffice antes de repetir.");
      } else {
        if (!data.review || !["live","simulation"].includes(data.mode) || (data.mode === "live" && !data.token)) throw new Error();
        setReview(data);
      }
    } catch {
      setError(sending ? "Resultado incerto. Não repita o pedido. Consulte o backoffice da EasyPay." :
        "Não foi possível preparar o pedido. Confirme se iniciou o novo painel local.");
    } finally {
      if (sending) setReview(undefined);
      pending.current = false;
      setBusy(false);
    }
  }

  function prepare(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const methods = f.getAll("methods");
    if (!methods.length) return setError("Selecione pelo menos um método.");
    void request({prepare:{...Object.fromEntries(f), methods}});
  }

  function confirmSms(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (live && review?.token) void request({token:review.token, code:new FormData(event.currentTarget).get("code")}, true);
  }

  return <>
    <header className={s.head}>
      <div><small>EasyPay · Pagamento individual</small><h1>Pay by Link</h1>
        <p>O sócio recebe um link por SMS e escolhe entre os métodos que selecionar.</p></div>
      <strong><ShieldCheck size={18}/>{live || index?.live ? "Produção · SMS real" : index ? "Simulação" : "Envio com confirmação"}</strong>
    </header>
    <div className={s.grid}>
      <form className={s.card} ref={form} onReset={() => setRegion("PT")} onSubmit={prepare} autoComplete="off" onChange={() => setError("")}>
        <small>Dados do cliente</small><h2>Preparar link de pagamento</h2>
        <fieldset className={s.fields} disabled={busy || !!review || !!done}>
          <label>N.º de sócio<input name="member" required pattern="[A-Za-z]?[0-9]{1,15}" placeholder="A200"/></label>
          <label>Nome do cliente<input name="name" required maxLength={100} placeholder="Nome completo"/></label>
          <div className={s.mobile}>
            <label htmlFor="sms-phone">Telemóvel</label>
            <div>
              <select aria-label="Indicativo do país" name="country" value={region}
                onChange={event => setRegion(event.target.value)} title={names.of(region)}>
                {Object.entries(codes).map(([iso,code]) =>
                  <option key={iso} value={iso} title={names.of(iso)}>({iso}) +{code}</option>)}
              </select>
              <input id="sms-phone" name="phone" type="tel" required maxLength={24}
                placeholder={region === "PT" ? "9XX XXX XXX" : "Número nacional"}/>
            </div>
          </div>
          <label>Valor (€)<input name="amount" required inputMode="decimal" placeholder="5,00"/></label>
          <label>Válido até (Lisboa)<input name="expires" type="date" required max="2037-12-31"/></label>
          <label>Descrição<input name="description" required maxLength={120} defaultValue="Mensalidade EPIC Fitness"/></label>
        </fieldset>
        <fieldset className={s.options} disabled={busy || !!review || !!done}>
          <legend>Métodos disponíveis para o sócio</legend>
          <label><input type="checkbox" name="methods" value="MBW" defaultChecked/> MB WAY</label>
          <label><input type="checkbox" name="methods" value="MB" defaultChecked/> Multibanco</label>
        </fieldset>
        {!review && !done && <div className={s.actions}>
          <button type="submit" disabled={busy}>{busy ? "A preparar…" : "Rever dados"}</button>
          <button type="reset" disabled={busy} onClick={() => setError("")}>Limpar</button>
        </div>}
        {error && <p className={s.error} role="alert">{error}</p>}
        {done && <><p className={s.ok} role="status">{done}</p>
          <div className={s.actions}><button type="button" onClick={() => {form.current?.reset();setDone("");}}>Novo pedido</button></div></>}
      </form>
      <aside className={s.side}>
        <MessageSquare size={24}/><h2>SMS da EasyPay</h2>
        {!d && <p>A EasyPay define o texto da mensagem. «Rever dados» não cria o link nem envia SMS.</p>}
        {d && <>
          <div className={s.summary}>
            <strong>{d.amount.replace(".",",")} €</strong>
            <div>{d.name} · Sócio {d.member}</div><b>{d.phone}</b>
            <div>{d.description}</div>
            <div>Até {d.expires.split("-").reverse().join("/")} às 23:59</div>
            <div>{d.methods.map(m=>m==="MB"?"Multibanco":"MB WAY").join(" · ")}</div>
          </div>
          {live ? <form onSubmit={confirmSms}>
            <p><b>Produção.</b> A confirmação cria um link real e solicita um SMS para este número.</p>
            <label>Código do terminal local (3 min)<input className={s.pin} name="code" autoComplete="off" inputMode="numeric" pattern="[0-9]{6}" required maxLength={6}/></label>
            <div className={s.actions}>
              <button type="submit" disabled={busy}><Send size={16}/>{busy?"A aguardar…":"Criar link e pedir SMS"}</button>
              <button type="button" disabled={busy} onClick={()=>setReview(undefined)}>Voltar</button>
            </div>
          </form> : <div role="status"><p>Simulação validada. Nenhum link criado ou SMS enviado.</p>
            <div className={s.actions}><button onClick={()=>setReview(undefined)}>Editar dados</button></div></div>}
        </>}
      </aside>
    </div>
    <section className={s.history} aria-label="Histórico de links">
      <div className={s.lookup}>
        <div><small>Histórico local · EasyPay</small><h2>Últimos 10 links criados</h2></div>
        <button type="button" disabled={busy} onClick={() => setReload(n => n + 1)}>Atualizar histórico</button>
      </div>
      <p>Pedidos reais deste computador, por ordem de criação. A indicação de SMS não confirma a entrega nem o pagamento.</p>
      {unavailable || index?.items === null ? <p className={s.error}>Histórico indisponível. Confirme se iniciou o painel atualizado.</p>
        : !index ? <p>A carregar…</p> : !index.items.length ? <p>Ainda não há links registados nesta versão. As simulações não são guardadas.</p> :
        <ol>{index.items.map((row,i) => <li key={row.at + i}>
          <div><b>Sócio {row.member}</b><strong>{row.amount.replace(".",",")} €</strong></div>
          <span>{row.phone}</span>
          <span>{row.methods.map(m=>m==="MB"?"Multibanco":"MB WAY").join(" · ")}</span>
          <span>Validade {row.expires.split("-").reverse().join("/")}</span>
          <span>{row.sms ? "SMS solicitado" : "Canal por confirmar"}</span>
          <time dateTime={row.at}>{dateFormat.format(new Date(row.at))}</time>
        </li>)}</ol>}
    </section>
  </>;
}
