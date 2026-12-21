"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ShieldCheck, Send, ChevronLeft, Wifi, BatteryFull, Video, RefreshCw, History, X, Link2 } from "lucide-react";
import Validity, { today, add, pt } from "./Validity";
import s from "./preview.module.css";

type Order = { member:string; name:string; phone:string; amount:string; expires:string; description:string; methods:string[] };
type Review = { mode:"simulation"|"live"; review:Order; token?:string };

type Entry = Pick<Order,"member"|"phone"|"amount"|"expires"|"methods"> & { at:string; sms:boolean; operator?:string; name?:string };
type Index = { countries:Record<string,number>; items:Entry[]|null; shared?:boolean; live:boolean };
const dateFormat = new Intl.DateTimeFormat("pt-PT", {dateStyle:"short", timeStyle:"short", timeZone:"Europe/Lisbon"});
const names = new Intl.DisplayNames(["pt-PT"], {type:"region"});

export default function SmsForm() {
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const modal = useRef<HTMLDialogElement>(null);
  const [expires, setExpires] = useState(()=>add(today(),30));
  const [draft,setDraft] = useState({amount:"",name:"",description:"Mensalidade EPIC Fitness"});
  const [denied,setDenied] = useState(false);
  const [generation,setGeneration] = useState(0);
  const [uncertain,setUncertain] = useState(false);
  useEffect(()=>{
    if (review && modal.current && !modal.current.open) modal.current.showModal();
  },[review]);
  const [index, setIndex] = useState<Index>();
  const [unavailable, setUnavailable] = useState(false);
  const [reload, setReload] = useState(0);
  const [region, setRegion] = useState("PT");
  const codes = index?.countries ?? {PT:351};
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/backend/pay-by-link/sms", {
      method:"POST", headers:{"Content-Type":"application/json"}, cache:"no-store",
      body:JSON.stringify({recent:true}), signal:controller.signal,
    }).then(async r => {
      if (r.status===403 || r.status===401) {
        if (!controller.signal.aborted) setDenied(true);
        return;
      }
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
      const r = await fetch("/api/backend/pay-by-link/sms", {
        method:"POST", headers:{"Content-Type":"application/json"}, cache:"no-store",
        body:JSON.stringify(body), signal:AbortSignal.timeout(60000),
      });
      const data = await r.json();
      if (r.status === 401) return setError("Volte a iniciar sessão.");
      if (r.status === 403) return setError("A confirmação expirou ou o acesso foi recusado. Volte a rever os dados.");
      if (data.error === "duplicate") return setError("Já existe uma tentativa para este sócio, valor e validade no histórico de pedidos. Consulte a EasyPay antes de repetir.");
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
      if (sending) setUncertain(true);
      setError(sending ? "Resultado incerto. Não repita o pedido. Consulte o backoffice da EasyPay." :
        "Não foi possível preparar o pedido. Verifique o acesso ao serviço.");
    } finally {
      if (sending) setReview(undefined);
      pending.current = false;
      setBusy(false);
    }
  }

  function prepare(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || done || review || uncertain || !index) return;
    if (expires < today()) return setError("Selecione uma validade a partir de hoje.");
    if (!draft.name.trim() || !draft.description.trim()) return setError("Preencha o nome e a descrição.");
    const normal = draft.amount.trim().replace(/\s*€$/, "").replace(",",".");
    if (!/^[0-9]{1,7}(?:[.][0-9]{1,2})?$/.test(normal) || Number(normal)<=0.5) return setError("Indique um valor superior a 0,50 € com até duas casas decimais.");
    const f = new FormData(event.currentTarget);
    const methods = f.getAll("methods");
    if (!methods.length) return setError("Selecione pelo menos um método.");
    void request({prepare:{...Object.fromEntries(f), methods}});
  }

  function reset() {
    setDraft({amount:"",name:"",description:"Mensalidade EPIC Fitness"});
    setExpires(add(today(),30)); setRegion("PT"); setError(""); setDone("");
    setGeneration(v=>v+1);
  }
  if (denied) return <p role="alert">Sem acesso ao Pay by Link. Confirme a sessão e a autorização.</p>;
  if (!index) return <p role="status">{unavailable?"Serviço indisponível. Confirme a versão do painel e a sessão.":"A verificar o acesso…"}</p>;
  const amount = draft.amount.trim().replace(/\s*€$/, "").replace(",",".");
  const price = /^[0-9]{1,7}([.][0-9]{1,2})?$/.test(amount) ? Number(amount).toFixed(2) : "—";
  const first = draft.name.trim().split(/\s+/)[0];
  const locked = busy || !!done || uncertain;
  return <>
    <header className={s.head}>
      <div><small>EasyPay · Pagamento individual</small><h1>Pay by Link</h1>
        <p>Envie um link por SMS para o sócio escolher como pagar.</p></div>
      <span><ShieldCheck size={16}/>{index.live?"Envio real":"Teste local · Sem envio"}</span>
    </header>
    <div className={s.grid}>
      <form className={s.card} key={generation} onSubmit={prepare} autoComplete="off" onChange={()=>setError("")}>
        <small>Dados do cliente</small><h2>Preparar pagamento</h2>
        <fieldset className={s.fields} disabled={locked}>
          <label>N.º de sócio<input name="member" required pattern="[A-Za-z]?[0-9]{1,15}" title="Até 15 algarismos com uma letra inicial opcional" placeholder="A200"/></label>
          <label>Nome do cliente<input name="name" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} required maxLength={100} placeholder="Nome completo"/></label>
          <div className={s.mobile}>
            <label htmlFor="sms-phone">Telemóvel</label>
            <div>
              <select aria-label="Indicativo do país" name="country" value={region}
                onChange={e=>setRegion(e.target.value)} title={names.of(region)}>
                {Object.entries(codes).map(([iso,code]) =>
                  <option key={iso} value={iso} title={names.of(iso)}>({iso}) +{code}</option>)}
              </select>
              <input id="sms-phone" name="phone" type="tel" required maxLength={24} placeholder={region==="PT"?"9XX XXX XXX":"Número nacional"}/>
            </div>
          </div>
          <label>Valor (€)<input name="amount" required inputMode="decimal" placeholder="5,00 €" value={draft.amount}
            onChange={e=>setDraft({...draft,amount:e.target.value})}
            onBlur={()=>{if(price!=="—") setDraft({...draft,amount:price.replace(".",",")+" €"});}}/></label>
          <Validity value={expires} change={day=>{setExpires(day);setError("");}}/>
          <label>Descrição<input name="description" required maxLength={120} value={draft.description}
            onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
        </fieldset>
        <fieldset disabled={locked} className={s.options}>
          <legend>Métodos disponíveis para o sócio</legend>
          <label><input type="checkbox" name="methods" value="MBW" defaultChecked/> MB WAY</label>
          <label><input type="checkbox" name="methods" value="MB" defaultChecked/> Multibanco</label>
        </fieldset>
        {error && <p className={s.error} role="alert">{error}</p>}
        {done && <p className={s.ok} role="status">{done}</p>}
        <div className={s.actions}>
          {done ? <button type="button" className={s.primary} onClick={reset}>Novo pedido</button> :
           !uncertain && <><button type="submit" className={s.primary} disabled={busy || !!review}><Link2 size={17}/>
             {busy?"A aguardar…":index.live?"Criar link e enviar SMS":"Rever dados"}</button>
           <button type="button" disabled={busy} onClick={reset}>Limpar</button></>}
        </div>
      </form>
      <aside className={s.side}>
        <div className={s.phone}>
          <div className={s.bar}>09:41<i/><Wifi size={13}/><BatteryFull size={16}/></div>
          <div className={s.sender}><ChevronLeft size={18}/><b>E</b>EASYPAY<Video size={16}/></div>
          <div className={s.today}>Mensagem de texto · SMS</div>
          <div className={s.bubble}>Olá{first?" "+first:""},<br/>Tem um pedido de pagamento no valor de {price} € referente a {draft.description || "—"} com data limite de pagamento {expires} 23:59:59<br/>Link de Pagamento<br/><u>https://easypay.pt/s/…</u></div>
          <div className={s.home}/>
        </div>
        <p>Exemplo ilustrativo · Texto definido pela EasyPay</p>
      </aside>
    </div>
    {d && <dialog ref={modal} className={s.confirm} aria-label="Confirmar pagamento" onCancel={e=>{e.preventDefault();if(!busy)setReview(undefined);}}>
      <small>{live?"Produção · SMS real":"Teste · Sem envio"}</small>
      <h2>{live?"Confirmar envio por SMS":"Rever dados"}</h2>
      <dl>
        {[["Sócio",d.member+" · "+d.name],["Telemóvel",d.phone],["Valor",d.amount.replace(".",",")+" €"],
          ["Validade",pt(d.expires)+" · 23:59"],["Descrição",d.description],["Métodos",d.methods.map(m=>m==="MB"?"Multibanco":"MB WAY").join(" · ")]].map(([label,v])=>
          <div key={label}><dt>{label}</dt><dd>{v}</dd></div>)}
      </dl>
      <p>{live?"Ao confirmar, a EasyPay cria um link real e solicita um SMS para este número.":"Dados validados. Nenhum link criado ou SMS enviado."}</p>
      <div className={s.actions}>
        <button type="button" disabled={busy} onClick={()=>setReview(undefined)}><X size={14}/>{live?"Cancelar":"Editar dados"}</button>
        {live && <button className={s.primary} type="button" disabled={busy}
          onClick={()=>void request({token:review.token,confirm:true,review:d},true)}><Send size={15}/>{busy?"A enviar…":"Confirmar e enviar SMS"}</button>}
      </div>
    </dialog>}
    <section className={s.history} aria-label="Histórico de links">
      <div className={s.lookup}>
        <div><small>{index.shared?"Histórico partilhado":"Histórico local"}</small><h2><History size={17}/>Últimos 10 links criados</h2></div>
        <button type="button" disabled={busy} onClick={()=>setReload(n=>n+1)}><RefreshCw size={14}/> Atualizar</button>
      </div>
      {unavailable || !index.items ? <p className={s.error}>Histórico indisponível.</p>
        : !index.items.length ? <p>Ainda não há links registados. Os testes sem envio ficam fora do histórico.</p> :
        <ol>{index.items.map((row,i)=><li key={row.at+i}>
          <div><b>{row.name || "Sócio "+row.member}</b><strong>{row.amount.replace(".",",")} €</strong></div>
          {row.name && <span>Sócio {row.member}</span>}
          <span>{row.phone}</span>
          <span>{row.methods.map(m=>m==="MB"?"Multibanco":"MB WAY").join(" · ")}</span>
          <span>Validade {pt(row.expires)}</span>
          <span>{row.sms?"SMS solicitado":"Canal por confirmar"}</span>
          {row.operator && <span>Por {row.operator}</span>}
          <time dateTime={row.at}>{dateFormat.format(new Date(row.at))}</time>
        </li>)}</ol>}
      <p>O pedido de SMS não confirma a entrega nem o pagamento.</p>
    </section>
  </>;
}
