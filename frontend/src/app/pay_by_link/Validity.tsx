import { useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import s from "./preview.module.css";

export function today() {
  const parts = new Intl.DateTimeFormat("pt-PT",{timeZone:"Europe/Lisbon",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  return ["year","month","day"].map(type=>parts.find(p=>p.type===type)?.value).join("-");
}
const at = (iso:string)=>new Date(iso+"T00:00:00Z");
export const add = (iso:string, days:number)=>new Date(+at(iso)+days*86400000).toISOString().slice(0,10);
export const pt = (iso:string)=>iso.split("-").reverse().join("/");
const title = new Intl.DateTimeFormat("pt-PT",{timeZone:"UTC",month:"long",year:"numeric"});

export default function Validity({value,change}:{value:string;change:(day:string)=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [start, setStart] = useState(value.slice(0,7)+"-01");
  const now = today();
  const diff = (+at(value) - +at(now))/86400000;
  const first = add(start,-((at(start).getUTCDay()+6)%7));
  const next = add(start,32).slice(0,7)+"-01";
  const prev = add(start,-1).slice(0,7)+"-01";
  function pick(day:string) { change(day); dialog.current?.close(); }
  return <div>
    <input type="hidden" name="expires" value={value}/>
    <div className={s.caption}>Válido até · 23:59 de Lisboa</div>
    <button className={s.date} type="button" aria-haspopup="dialog" aria-label={"Alterar validade "+pt(value)}
      onClick={()=>{setStart(value.slice(0,7)+"-01");dialog.current?.showModal();}}>
      <CalendarDays size={16}/> {pt(value)} <span>{diff===0?"Hoje":diff===1?"1 dia":diff+" dias"}</span>
    </button>
    <dialog ref={dialog} className={s.calendar} aria-label="Validade do link">
      <small>Validade do link</small>
      <div className={s.shortcuts}>{[3,7,15,30].map(n=>
        <button type="button" key={n} aria-pressed={diff===n} onClick={()=>pick(add(now,n))}>{n} dias</button>)}</div>
      <div className={s.month}>
        <button type="button" aria-label="Mês anterior" disabled={start<=now.slice(0,7)+"-01"} onClick={()=>setStart(prev)}><ChevronLeft size={18}/></button>
        <b aria-live="polite">{title.format(at(start))}</b>
        <button type="button" aria-label="Mês seguinte" disabled={next>"2037-12-31"} onClick={()=>setStart(next)}><ChevronRight size={18}/></button>
      </div>
      <div className={s.days}>
        {["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"].map(w=><span key={w}>{w}</span>)}
        {Array.from({length:42},(_,i)=>{
          const day = add(first,i);
          if(day<start || day>=next) return <span key={day}/>;
          return <button type="button" key={day} aria-label={pt(day)} disabled={day<now}
            aria-pressed={day===value} aria-current={day===now?"date":undefined} onClick={()=>pick(day)}>{Number(day.slice(-2))}</button>;
        })}
      </div>
      <div className={s.month}><span>{pt(value)} · 23:59</span>
        <button type="button" onClick={()=>dialog.current?.close()}>Fechar</button></div>
    </dialog>
  </div>;
}
