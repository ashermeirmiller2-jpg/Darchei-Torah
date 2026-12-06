import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Source = {label: string; href?: string};
type Section = {heading?: string; paragraphs: string[]};
type Edition = {title: string; sections: Section[]; sources: Source[]; pdf?: string};
type Packet = {status: 'ready'|'excerpt'; paragraphs: string[]; written: Partial<Record<'en'|'he',Edition>>};
type Props = {recordingId: string; title: string; rabbi?: string};
type Mode = 'transcript'|'written';
type Progress = 'idle'|'loading'|'missing'|'error'|'loaded';
const isRecord=(v: unknown): v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const txt=(v: unknown, n=12000): v is string => typeof v==='string' && v.trim().length>0 && v.length<=n;
const paragraphs=(p:unknown): p is string[] => Array.isArray(p)&&p.length>0&&p.length<=2000&&p.every(t=>txt(t));
function sourceHref(s:Record<string,unknown>) {
  if(s.verified!==true||typeof s.url!=='string')return undefined;
  try {
    const u=new URL(s.url);
    if(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&['hebrewbooks.org','www.hebrewbooks.org','beta.hebrewbooks.org'].includes(u.hostname))return u.href;
  } catch {}
  return undefined;
}
function parseEdition(v:unknown, id:string, lang:'en'|'he'): Edition|undefined {
  if(!isRecord(v)||v.reviewed!==true||!txt(v.title,350)||!Array.isArray(v.sections)||v.sections.length<1||v.sections.length>150)return undefined;
  const sections:Section[]=[];
  for(const s of v.sections){
    if(!isRecord(s)||!paragraphs(s.paragraphs))return undefined;
    sections.push({heading:txt(s.heading,200)?s.heading:undefined,paragraphs:s.paragraphs});
  }
  const sources:Source[]=[];
  if(Array.isArray(v.sources))for(const s of v.sources.slice(0,200)){
    if(isRecord(s)&&txt(s.label,350))sources.push({label:s.label,href:sourceHref(s)});
  }
  const pdf='/shivti-transcripts/'+encodeURIComponent(id)+'-written-'+lang+'.pdf';
  return {title:v.title,sections,sources,pdf:v.pdf===pdf?pdf:undefined};
}
function parsePacket(v:unknown,id:string):Packet|null {
  if(!isRecord(v)||v.version!==2||v.recordingId!==id||(v.status!=='ready'&&v.status!=='excerpt')||!paragraphs(v.paragraphs))return null;
  if(v.status==='ready'&&v.reviewed!==true)return null;
  const written:Packet['written']={};
  if(v.status==='ready'&&isRecord(v.written))for(const lang of ['en','he'] as const){
    const e=parseEdition(v.written[lang],id,lang);
    if(e)written[lang]=e;
  }
  return {status:v.status,paragraphs:v.paragraphs,written};
}
const styles=`
  .sh-launch{appearance:none;display:inline-flex;align-items:center;gap:.65rem;border:1px solid #dce4eb;border-radius:.8rem;background:#edf5f4;color:#086368;font:700 15px system-ui;padding:.66rem .95rem;min-height:44px;cursor:pointer;margin-block:12px 20px}
  .sh-drawer{position:fixed;inset:0 0 0 auto;z-index:900;width:min(490px,100vw);height:100dvh;box-sizing:border-box;display:flex;flex-direction:column;background:#fff;color:#172c44;box-shadow:-12px 0 55px #102b452b;font:15px system-ui;border-inline-start:1px solid #dce4eb}
  .sh-drawer *{box-sizing:border-box}
  .sh-head{padding:calc(15px + env(safe-area-inset-top)) 20px 14px;border-bottom:1px solid #dce4eb;background:#f8fbfb}
  .sh-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .sh-kicker{font-size:11px;letter-spacing:.14em;font-weight:800;color:#086368}
  .sh-title{font-family:Georgia,serif;font-size:24px;margin:4px 0 0;line-height:1.2;overflow-wrap:anywhere}
  .sh-byline{margin:5px 0 0;color:#526479;font-size:13px}
  .sh-controls{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
  .sh-control,.sh-close{min-height:44px;border:1px solid #dce4eb;border-radius:9px;background:#fff;color:#086368;font:700 14px system-ui;padding:.4rem .85rem;cursor:pointer}
  .sh-close{min-width:44px;padding:.35rem;font-size:22px;line-height:1;flex:none}
  .sh-control[aria-pressed=true]{background:#086368;border-color:#086368;color:white}
  .sh-drawer :focus-visible,.sh-launch:focus-visible{outline:3px solid #097a83;outline-offset:2px}
  .sh-body{min-height:0;overflow:auto;overscroll-behavior:contain;padding:18px 20px calc(24px + env(safe-area-inset-bottom));font-size:16px;line-height:1.75}
  .sh-body p{margin:0 0 1em;overflow-wrap:anywhere}
  .sh-note{background:#edf5f4;border-radius:10px;padding:.7rem .85rem;font-size:14px;line-height:1.5}
  .sh-edition h2,.sh-edition h3{line-height:1.35;margin:.7em 0 .55em}
  .sh-edition a{color:#086368;text-underline-offset:3px}
  .sh-download{display:inline-flex;align-items:center;min-height:44px}
  @media(max-width:520px){.sh-drawer{border-inline-start:0}.sh-head,.sh-body{padding-inline:16px}}
`;
export function ShiurStudy({recordingId,title,rabbi}:Props){
  const [open,setOpen]=useState(false),[mode,setMode]=useState<Mode>('transcript');
  const [lang,setLang]=useState<'en'|'he'>('en'),[packet,setPacket]=useState<Packet|null>(null);
  const [progress,setProgress]=useState<Progress>('idle'),[retry,setRetry]=useState(0);
  const launcher=useRef<HTMLButtonElement>(null),closeButton=useRef<HTMLButtonElement>(null),body=useRef<HTMLDivElement>(null);
  useEffect(()=>{setOpen(false);setMode('transcript');setLang('en');setPacket(null);setProgress('idle');},[recordingId]);
  useEffect(()=>{
    if(!open)return;
    if(!/^[-A-Za-z0-9_:]{1,180}$/.test(recordingId)){setProgress('missing');return;}
    const abort=new AbortController();
    setProgress('loading');setPacket(null);
    fetch('/shivti-transcripts/'+encodeURIComponent(recordingId)+'.json',{signal:abort.signal})
      .then(async r=>{
        if(r.status===404||(r.ok&&!r.headers.get('content-type')?.includes('application/json')))return null;
        if(!r.ok)throw Error('Transcript fetch failed');
        return parsePacket(await r.json(),recordingId);
      })
      .then(v=>{if(!abort.signal.aborted){setPacket(v);setProgress(v?'loaded':'missing');setLang(v?.written.en?'en':v?.written.he?'he':'en');}})
      .catch(()=>{if(!abort.signal.aborted)setProgress('error');});
    return ()=>abort.abort();
  },[open,recordingId,retry]);
  useEffect(()=>{
    if(!open)return;
    closeButton.current?.focus();
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();setOpen(false);launcher.current?.focus();}};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[open]);
  useEffect(()=>{body.current?.scrollTo(0,0)},[mode,lang]);
  const close=()=>{setOpen(false);launcher.current?.focus();};
  const display=packet?.written[lang];
  return <>
    <style>{styles}</style>
    <button type="button" className="sh-launch" ref={launcher} aria-expanded={open} aria-controls={open?'shivti-study-drawer':undefined} onClick={()=>open?close():setOpen(true)}>
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg> Transcript
    </button>
    {open&&typeof document!=='undefined'&&createPortal(
      <aside id="shivti-study-drawer" className="sh-drawer" aria-label="Shivti study sidebar">
        <header className="sh-head">
          <div className="sh-top"><div>
            <div className="sh-kicker">SHIVTI STUDY</div>
            <h2 className="sh-title" dir="auto">{title}</h2>
            {rabbi&&<p className="sh-byline" dir="auto">{rabbi}</p>}
          </div><button type="button" className="sh-close" ref={closeButton} aria-label="Close study sidebar" onClick={close}>×</button></div>
          <nav className="sh-controls" aria-label="Reading mode">
            <button type="button" className="sh-control" aria-pressed={mode==='transcript'} onClick={()=>setMode('transcript')}>Transcript</button>
            <button type="button" className="sh-control" aria-pressed={mode==='written'} onClick={()=>setMode('written')}>Written Shiur</button>
          </nav>
        </header>
        <div className="sh-body" ref={body}>
          {(progress==='idle'||progress==='loading')&&<p role="status">Loading study text…</p>}
          {progress==='error'&&<div role="status"><p>Study text couldn’t load.</p><button type="button" className="sh-control" onClick={()=>setRetry(n=>n+1)}>Try again</button></div>}
          {mode==='transcript'&&progress==='missing'&&<p role="status">This shiur’s transcript isn’t ready yet.</p>}
          {mode==='transcript'&&packet&&<>
            {packet.status==='excerpt'&&<p className="sh-note"><strong>Short transcript preview.</strong> This is only an excerpt, not the full shiur.</p>}
            <article aria-label="Spoken transcript">{packet.paragraphs.map((p,i)=><p key={i} dir="auto">{p}</p>)}</article>
          </>}
          {mode==='written'&&(progress==='loaded'||progress==='missing')&&<>
            {!display&&<p role="status">The Written Shiur isn’t ready yet.</p>}
            {!!display&&<>
              <div className="sh-controls" aria-label="Written Shiur language">
                {(['en','he'] as const).filter(l=>packet?.written[l]).map(l=><button key={l} type="button" className="sh-control" lang={l} aria-pressed={lang===l} onClick={()=>setLang(l)}>{l==='en'?'English':'עברית'}</button>)}
              </div>
              <article className="sh-edition" dir={lang==='he'?'rtl':'ltr'} lang={lang}>
                <h2>{display.title}</h2>
                <p className="sh-note">{lang==='he'?'מעובד מתוך השיעור המוקלט':'Adapted from the recorded shiur'}</p>
                {display.sections.map((s,i)=><section key={i}>{s.heading&&<h3>{s.heading}</h3>}{s.paragraphs.map((p,j)=><p key={j} dir="auto">{p}</p>)}</section>)}
                {!!display.sources.length&&<section><h3>{lang==='he'?'מראי מקומות':'Mareh mekomos'}</h3><ul>{display.sources.map((s,i)=><li key={i}>{s.href?<a href={s.href} target="_blank" rel="noopener noreferrer">{s.label} · HebrewBooks ↗</a>:s.label}</li>)}</ul></section>}
                {display.pdf&&<a className="sh-download" download href={display.pdf}>{lang==='he'?'הורדת PDF בעברית':'Download English PDF'}</a>}
              </article>
            </>}
          </>}
        </div>
      </aside>,document.body)}
  </>;
}
