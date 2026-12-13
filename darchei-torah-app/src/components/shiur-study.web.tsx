import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { Link, usePathname } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useListener, type ListenerRecording } from '@/components/listener-provider';

type Source = {label: string; href?: string};
type Section = {heading?: string; paragraphs: string[]};
type Edition = {title: string; sections: Section[]; sources: Source[]; pdf?: string; seferStyle?: true};
type Speaker = 'rabbi'|'audience'|'unclear';
type Turn = {speaker: Speaker; text: string};
type Packet = {status: 'ready'|'excerpt'|'draft'; paragraphs: string[]; turns?: Turn[]; written: Partial<Record<'en'|'he',Edition>>; writtenDraft?: Partial<Record<'en'|'he',Edition>>};
type StudyInfo = {recordingId: string; title: string; rabbi?: string; rabbiHref?: string};
type Props = StudyInfo & {startOpen?: boolean; onPlay?: () => void};
type Request = StudyInfo & {pathname: string; revision: number; trigger: HTMLElement|null};
type StudyController = {
  selectedId?: string;
  open: (info: StudyInfo, trigger?: unknown) => void;
  refresh: (info: StudyInfo) => void;
};
const StudyContext = createContext<StudyController>({open:()=>{},refresh:()=>{}});
export const useShiurStudy = () => useContext(StudyContext);
export function usePlayShiurForStudy() {
  const {activeRecording,status,player,play}=useListener();
  return (recording: ListenerRecording, queue: ListenerRecording[] = [recording]) => {
    if(activeRecording?.id===recording.id) {
      if(!status.playing) player.play();
    } else play(recording,queue);
  };
}
export function ShiurStudyProvider({children}: {children: ReactNode}) {
  const pathname=usePathname();
  const [request,setRequest]=useState<Request|null>(null);
  const nextRevision=useRef(0);
  const open=useCallback((info:StudyInfo, trigger?:unknown)=>{
    if(!hasFullTranscript(info.recordingId))return;
    const element=typeof HTMLElement!=='undefined'&&trigger instanceof HTMLElement?trigger:
      typeof document!=='undefined'&&typeof HTMLElement!=='undefined'&&document.activeElement instanceof HTMLElement?document.activeElement:null;
    setRequest({...info,pathname,revision:++nextRevision.current,trigger:element});
  },[pathname]);
  const refresh=useCallback((info:StudyInfo)=>{
    setRequest(current=>current?.recordingId===info.recordingId&&current.pathname===pathname&&
      (current.title!==info.title||current.rabbi!==info.rabbi||current.rabbiHref!==info.rabbiHref)
      ? {...current,...info}:current);
  },[pathname]);
  useEffect(()=>{setRequest(current=>current&&current.pathname!==pathname?null:current)},[pathname]);
  const selected=request?.pathname===pathname?request:null;
  const close=useCallback(()=>{
    setRequest(null);
    if(selected?.trigger?.isConnected)selected.trigger.focus();
  },[selected]);
  return <StudyContext.Provider value={{selectedId:selected?.recordingId,open,refresh}}>
    {children}
    <style>{styles}</style>
    {selected&&typeof document!=='undefined'&&createPortal(<ShiurStudyDrawer key={selected.revision} {...selected} onClose={close}/>,document.body)}
  </StudyContext.Provider>;
}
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
function transcriptRuns(text: string) {
  const rtlScript = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;
  const spans: Array<{direction: 'ltr'|'rtl'; start: number; end: number}> = [];
  for (const match of text.matchAll(/\p{L}/gu)) {
    const start = match.index!;
    const end = start + match[0].length;
    const direction = rtlScript.test(match[0]) ? 'rtl' : 'ltr';
    const prior = spans[spans.length - 1];
    if (prior?.direction === direction && !/[\r\n]/u.test(text.slice(prior.end, start))) prior.end = end;
    else spans.push({direction, start, end});
  }
  const first = text.replace(/^\s*(?:\[[^\]\r\n]{1,60}\]\s*)+/u, '').match(/\p{L}/u);
  const base = first ? (rtlScript.test(first[0]) ? 'rtl' : 'ltr') : spans[0]?.direction ?? 'ltr';
  const mixed = spans.some(span => span.direction === 'rtl') && spans.some(span => span.direction === 'ltr');
  return {base, spans: mixed ? spans : []};
}
function TranscriptParagraph({text}: {text: string}) {
  const {base, spans} = transcriptRuns(text);
  if (!spans.length) return <p dir="auto">{text}</p>;
  let offset = 0;
  const content: ReactNode[] = [];
  for (const span of spans) {
    // Keep neutral punctuation at a script boundary in the parent flow.
    if (offset < span.start) content.push(text.slice(offset, span.start));
    content.push(<bdi key={span.start} dir={span.direction}>{text.slice(span.start, span.end)}</bdi>);
    offset = span.end;
  }
  if (offset < text.length) content.push(text.slice(offset));
  return <p dir={base}>{content}</p>;
}
function writtenPdfFilename(title: string, lang: 'en'|'he') {
  // Keep both scripts readable while avoiding characters rejected in filenames.
  const clean = title.normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/gu, ' ')
    .replace(/[\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/\s+/gu, ' ')
    .replace(/^[ .]+|[ .]+$/gu, '');
  const stem = Array.from(clean).slice(0, 65).join('').replace(/[ .]+$/gu, '') || 'Written Shiur';
  return stem + ' (' + (lang === 'he' ? 'Hebrew' : 'English') + ').pdf';
}
function parseWrittenDraft(v:unknown,id:string,lang:'en'|'he'):Edition|undefined {
  // This separate field is publisher opt-in. It cannot grant reviewed status
  // or use reviewed-edition PDF URLs. Draft source links are never rendered.
  if(!isRecord(v)||v.reviewed!==false||!txt(v.title,350)||!Array.isArray(v.sections)||v.sections.length<1||v.sections.length>150)return undefined;
  const sections:Section[]=[];
  for(const s of v.sections) {
    if(!isRecord(s)||!paragraphs(s.paragraphs))return undefined;
    sections.push({heading:txt(s.heading,200)?s.heading:undefined,paragraphs:s.paragraphs});
  }
  const pdf='/shivti-transcripts/'+encodeURIComponent(id)+'-written-draft-'+lang+'.pdf';
  return {title:v.title,sections,sources:[],pdf:v.pdf===pdf?pdf:undefined,seferStyle:lang==='he'&&v.seferStyle===true?true:undefined};
}
// Only opted-in Hebrew Written Shiur drafts use emphasis. React escapes all text.
function writtenEmphasis(text: string) {
  return text.split(/(\*\*[^*\r\n]+\*\*)/u)
    .map((part,i)=>i%2===1?<strong key={i}>{part.slice(2,-2)}</strong>:part);
}
function parseTurns(value:unknown,spoken:string[]):Turn[]|undefined {
  if(!Array.isArray(value)||!value.length||value.length>2000)return undefined;
  const turns:Turn[]=[];
  for(const item of value) {
    if(!isRecord(item)||(item.speaker!=='rabbi'&&item.speaker!=='audience'&&item.speaker!=='unclear')||!txt(item.text))return undefined;
    turns.push({speaker:item.speaker,text:item.text});
  }
  const normalized=(text:string)=>text.replace(/\s+/gu,' ').trim();
  // Optional labels cannot add, omit, or reorder any of the transcript words.
  return normalized(turns.map(item=>item.text).join(' '))===normalized(spoken.join(' '))?turns:undefined;
}
function parsePacket(v:unknown,id:string):Packet|null {
  if(!isRecord(v)||v.version!==2||v.recordingId!==id||(v.status!=='ready'&&v.status!=='excerpt'&&v.status!=='draft')||!paragraphs(v.paragraphs))return null;
  if(v.status==='ready'&&v.reviewed!==true)return null;
  if(v.status==='draft'&&v.reviewed!==false)return null;
  const written:Packet['written']={};
  if(v.status==='ready'&&isRecord(v.written))for(const lang of ['en','he'] as const){
    const e=parseEdition(v.written[lang],id,lang);
    if(e)written[lang]=e;
  }
  const writtenDraft:NonNullable<Packet['writtenDraft']>={};
  if(v.status==='draft'&&isRecord(v.writtenDraft))for(const lang of ['en','he'] as const) {
    const e=parseWrittenDraft(v.writtenDraft[lang],id,lang);
    if(e)writtenDraft[lang]=e;
  }
  return {status:v.status,paragraphs:v.paragraphs,turns:parseTurns(v.turns,v.paragraphs),written,writtenDraft};
}
const styles=`
  .sh-launch{appearance:none;display:inline-flex;align-items:center;gap:.65rem;border:1px solid #dce4eb;border-radius:.8rem;background:#edf5f4;color:#086368;font:700 15px system-ui;padding:.66rem .95rem;min-height:44px;cursor:pointer;margin:0}
  .sh-unavailable{font:15px system-ui;color:#526479;margin:0;padding:.66rem 0}
  .sh-drawer{position:fixed;inset:0 0 0 auto;z-index:900;width:min(490px,100vw);height:auto;box-sizing:border-box;display:flex;flex-direction:column;background:#fff;color:#172c44;box-shadow:-12px 0 55px #102b452b;font:15px system-ui;border-inline-start:1px solid #dce4eb}
  .sh-drawer *{box-sizing:border-box}
  .sh-speaker{display:inline-block;border-radius:999px;background:#edf3f7;color:#274159;padding:2px 8px;margin-top:6px;font-size:12px;font-weight:700}
  .sh-speaker[data-audience=true]{background:#dcefeb;color:#12473f}
  .sh-written-draft{flex-basis:100%;margin:0;padding:8px 11px;background:#fff3d8;color:#614004;border-radius:6px;font-size:13px;font-weight:650;line-height:1.45}
  .sh-head{padding:calc(15px + env(safe-area-inset-top)) 20px 14px;border-bottom:1px solid #dce4eb;background:#f8fbfb}
  .sh-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .sh-kicker{font-size:11px;letter-spacing:.14em;font-weight:800;color:#086368}
  .sh-title{font-family:Georgia,serif;font-size:24px;margin:4px 0 0;line-height:1.2;overflow-wrap:anywhere}
  .sh-byline{margin:5px 0 0;color:#526479;font-size:13px}.sh-byline a{color:inherit;font:inherit;text-decoration:none}
  .sh-controls{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
  .sh-control,.sh-close{min-height:44px;border:1px solid #dce4eb;border-radius:9px;background:#fff;color:#086368;font:700 14px system-ui;padding:.4rem .85rem;cursor:pointer}
  .sh-close{min-width:44px;padding:.35rem;font-size:22px;line-height:1;flex:none}
  .sh-control[aria-pressed=true]{background:#086368;border-color:#086368;color:white}
  .sh-drawer :focus-visible,.sh-launch:focus-visible{outline:3px solid #097a83;outline-offset:2px}
  .sh-body{min-height:0;overflow:auto;overscroll-behavior:contain;padding:18px 20px calc(24px + env(safe-area-inset-bottom));font-size:16px;line-height:1.75}
  .sh-body p{margin:0 0 1em;overflow-wrap:anywhere}
  .sh-note{background:#edf5f4;border-radius:10px;padding:.7rem .85rem;font-size:14px;line-height:1.5}
  .sh-draft-note{background:#fff6dd;color:#604505;border:1px solid #e2cc87;border-inline-start:4px solid #a87412}
  .sh-draft-note strong{display:block;margin-block-end:2px}

  .sh-drawer[data-reading-mode=written]{width:min(690px,100vw)}
  .sh-body[data-written-ready=true]{background:#f5f8f8;padding:0 0 calc(22px + env(safe-area-inset-bottom));scroll-padding-top:68px}
  .sh-edition-tools{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:9px;flex-wrap:wrap;padding:9px clamp(14px,4vw,27px);background:#f8fbfb;border-bottom:1px solid #dce4eb}
  .sh-edition-languages{display:flex;align-items:center;gap:4px;padding:2px;background:#edf3f3;border-radius:11px}
  .sh-edition-languages .sh-control{border-color:transparent;padding-inline:.7rem}
  .sh-edition-languages .sh-control:not([aria-pressed=true]){background:transparent}
  .sh-download{display:inline-flex;align-items:center;gap:6px;min-height:44px;border:1px solid #bad0d0;border-radius:9px;padding:.3rem .65rem;background:#fff;color:#086368;font:700 .87rem system-ui;text-decoration:none}
  .sh-download:hover{background:#edf5f4;text-decoration:underline;text-underline-offset:3px}
  .sh-edition{max-width:64ch;margin:18px auto 0;width:calc(100% - 32px);background:#fff;border:1px solid #dce4eb;border-radius:14px;box-shadow:0 3px 14px #172c4409;padding:clamp(18px,4vw,32px);font-family:Georgia,"Noto Serif Hebrew",serif;color:#172c44;text-align:start}
  .sh-edition[lang=he]{font-family:"Noto Serif Hebrew","David","Times New Roman",serif;font-size:1.16rem;line-height:1.8}
  .sh-edition-header{border-block-end:1px solid #dce4eb;padding-block-end:14px;margin-block-end:20px}
  .sh-edition-kicker{font:800 .76rem system-ui;color:#086368;letter-spacing:.08em}
  .sh-edition[lang=he] .sh-edition-kicker{letter-spacing:normal}
  .sh-edition-header h2{font-size:clamp(1.58rem,4vw,2.15rem);line-height:1.22;margin:6px 0 8px;overflow-wrap:anywhere}
  .sh-edition-header .sh-edition-credit{font:400 .85rem/1.5 system-ui;color:#526479;margin:0}
  .sh-edition-chapter + .sh-edition-chapter{border-block-start:1px solid #e4ebef;padding-block-start:16px;margin-block-start:20px}
  .sh-edition-chapter h3,.sh-edition-sources h3{font-size:1.18em;line-height:1.35;margin:0 0 .55em}
  .sh-edition-chapter p:last-child{margin-block-end:0}
  .sh-edition-sources{background:#edf5f4;border-radius:10px;padding:.8rem 1rem;margin-block-start:24px}
  .sh-edition-source-list{list-style:none;padding:0;margin:0;font:400 .92rem/1.55 system-ui}
  .sh-edition-source-list li+li{border-block-start:1px solid #d4e2e2}
  .sh-edition-source-list li>span,.sh-edition-source-list a{display:block;padding:.65rem 0;overflow-wrap:anywhere}
  .sh-edition-source-list a{color:#086368;text-underline-offset:3px}
  .sh-visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
  .sh-source-site{white-space:nowrap}
  @media(max-width:520px){.sh-drawer{border-inline-start:0}.sh-head,.sh-body{padding-inline:16px}.sh-body[data-written-ready=true]{padding-inline:0}.sh-edition{width:calc(100% - 22px);margin-block-start:12px}}
`;
export function ShiurStudy({recordingId,title,rabbi,rabbiHref,startOpen=false,onPlay}:Props){
  const {selectedId,open,refresh}=useShiurStudy();
  const launcher=useRef<HTMLButtonElement>(null);
  const launchedFromLink=useRef<string|null>(null);
  const available=hasFullTranscript(recordingId);
  useEffect(()=>{
    if(!available)return;
    const info={recordingId,title,rabbi,rabbiHref};
    if(startOpen&&launchedFromLink.current!==recordingId){
      launchedFromLink.current=recordingId;
      open(info,launcher.current);
    } else refresh(info);
  },[available,startOpen,recordingId,title,rabbi,rabbiHref,open,refresh]);
  if(!available)return startOpen?<p role="status" className="sh-unavailable">This shiur’s full transcript isn’t available yet.</p>:null;
  const expanded=selectedId===recordingId;
  return <button type="button" className="sh-launch" ref={launcher} aria-expanded={expanded} aria-controls={expanded?'shivti-study-drawer':undefined} onClick={event=>{
    onPlay?.();
    open({recordingId,title,rabbi,rabbiHref},event.currentTarget);
  }}>
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg> Transcript
  </button>;
}

function ShiurStudyDrawer({recordingId,title,rabbi,rabbiHref,onClose}:StudyInfo & {onClose:()=>void}){
  const [mode,setMode]=useState<Mode>('transcript');
  const [lang,setLang]=useState<'en'|'he'>('en'),[packet,setPacket]=useState<Packet|null>(null);
  const [progress,setProgress]=useState<Progress>('idle'),[retry,setRetry]=useState(0);
  const closeButton=useRef<HTMLButtonElement>(null),body=useRef<HTMLDivElement>(null),drawer=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!/^[-A-Za-z0-9_:]{1,180}$/.test(recordingId)){setProgress('missing');return;}
    const abort=new AbortController();
    setProgress('loading');setPacket(null);
    fetch('/shivti-transcripts/'+encodeURIComponent(recordingId)+'.json',{signal:abort.signal})
      .then(async r=>{
        if(r.status===404||(r.ok&&!r.headers.get('content-type')?.includes('application/json')))return null;
        if(!r.ok)throw Error('Transcript fetch failed');
        const parsed=parsePacket(await r.json(),recordingId);
        return parsed?.status==='excerpt'?null:parsed;
      })
      .then(v=>{if(!abort.signal.aborted){setPacket(v);setProgress(v?'loaded':'missing');const options=v?.status==='draft'?v.writtenDraft:v?.written;setLang(options?.en?'en':options?.he?'he':'en');}})
      .catch(()=>{if(!abort.signal.aborted)setProgress('error');});
    return ()=>abort.abort();
  },[recordingId,retry]);
  useEffect(()=>{closeButton.current?.focus()},[]);
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();onClose();}};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[onClose]);
  useEffect(()=>{
    let dock:Element|null=null;
    const reserve=()=>{if(drawer.current)drawer.current.style.bottom=dock?Math.max(0,window.innerHeight-dock.getBoundingClientRect().top+8)+'px':'0';};
    const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(reserve);
    const locateDock=()=>{
      const next=document.querySelector('[data-testid="listening-dock"]');
      if(next===dock)return;
      resize?.disconnect();
      dock=next;
      if(dock)resize?.observe(dock);
      reserve();
    };
    locateDock();
    const changes=new MutationObserver(locateDock);
    changes.observe(document.body,{subtree:true,childList:true});
    window.addEventListener('resize',reserve);
    return ()=>{changes.disconnect();resize?.disconnect();window.removeEventListener('resize',reserve);};
  },[]);
  useEffect(()=>{body.current?.scrollTo(0,0)},[mode,lang]);
  const draftEdition=packet?.status==='draft';
  const availableEditions=draftEdition?packet?.writtenDraft:packet?.written;
  const display=availableEditions?.[lang];
  const speakerLabel:Record<Speaker,string>={rabbi:'Rabbi',audience:'Audience question',unclear:'Speaker unclear'};
  return <aside id="shivti-study-drawer" ref={drawer} className="sh-drawer" data-reading-mode={mode} aria-label="Shivti study sidebar">
        <header className="sh-head">
          <div className="sh-top"><div>
            <div className="sh-kicker">SHIVTI STUDY</div>
            <h2 className="sh-title" dir="auto">{title}</h2>
            {rabbi&&<p className="sh-byline" dir="auto">{rabbiHref?<Link testID="recording-metadata-link" href={rabbiHref as never} style={{ textDecorationLine: 'none' }}>{rabbi}</Link>:rabbi}</p>}
          </div><button type="button" className="sh-close" ref={closeButton} aria-label="Close study sidebar" onClick={onClose}>×</button></div>
          <nav className="sh-controls" aria-label="Reading mode">
            <button type="button" className="sh-control" aria-pressed={mode==='transcript'} onClick={()=>setMode('transcript')}>Transcript</button>
            <button type="button" className="sh-control" aria-pressed={mode==='written'} onClick={()=>setMode('written')}>Written Shiur</button>
          </nav>
        </header>
        <div className="sh-body" data-written-ready={mode==='written'&&!!display} ref={body}>
          {(progress==='idle'||progress==='loading')&&<p role="status">Loading study text…</p>}
          {progress==='error'&&<div role="status"><p>Study text couldn’t load.</p><button type="button" className="sh-control" onClick={()=>setRetry(n=>n+1)}>Try again</button></div>}
          {mode==='transcript'&&progress==='missing'&&<p role="status">This shiur’s transcript isn’t ready yet.</p>}
          {mode==='transcript'&&packet&&<>
            {packet.status==='excerpt'&&<p className="sh-note"><strong>Short transcript preview.</strong> This is only an excerpt, not the full shiur.</p>}
            {packet.status==='draft'&&<p className="sh-note sh-draft-note"><strong>Unreviewed transcript draft</strong> This draft may contain mistakes. Check the recording for exact wording and source quotations.</p>}
            <article aria-label="Spoken transcript">{packet.turns
              ? packet.turns.map((turn,i)=><div key={i}>
                  {packet.turns?.[i-1]?.speaker!==turn.speaker&&<span className="sh-speaker" data-audience={turn.speaker==='audience'}>{speakerLabel[turn.speaker]}</span>}
                  {turn.text.split(/\n\s*\n/u).map((p,j)=><TranscriptParagraph key={j} text={p}/>)}
                </div>)
              : packet.paragraphs.map((p,i)=><TranscriptParagraph key={i} text={p}/>)}</article>
          </>}
          {mode==='written'&&(progress==='loaded'||progress==='missing')&&<>
            {!display&&<p role="status">The Written Shiur isn’t ready yet.</p>}
            {!!display&&<>
              <div className="sh-edition-tools">
                {draftEdition&&<p className="sh-written-draft" role="note" dir={lang==='he'?'rtl':'ltr'} lang={lang}>{lang==='he'
                  ? 'עיבוד כתוב שטרם נבדק. זהו עיבוד של השיעור, לא ציטוט מילה במילה מפי הרב.'
                  : 'Written adaptation · Not reviewed. This is not a word-for-word transcript of the Rabbi’s shiur.'}</p>}
                <div className="sh-edition-languages" role="group" aria-label="Written Shiur language">
                  {(['en','he'] as const).filter(l=>availableEditions?.[l]).map(l=><button key={l} type="button" className="sh-control" lang={l} aria-pressed={lang===l} onClick={()=>setLang(l)}>{l==='en'?'English':'עברית'}</button>)}
                </div>
                {display.pdf&&<a className="sh-download" aria-label={lang==='he'?(draftEdition?'הורדת טיוטת PDF בעברית':'הורדת PDF בעברית'):(draftEdition?'Download English draft PDF':'Download English PDF')} lang={lang} dir={lang==='he'?'rtl':'ltr'} download={writtenPdfFilename(display.title || title, lang)} href={display.pdf}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
                  {lang==='he'?(draftEdition?'הורדת טיוטת PDF':'הורדת PDF'):(draftEdition?'Download draft PDF':'Download PDF')}
                </a>}
              </div>
              <article className="sh-edition" aria-labelledby="shivti-written-title" dir={lang==='he'?'rtl':'ltr'} lang={lang}>
                <header className="sh-edition-header">
                  <div className="sh-edition-kicker">{lang==='he'?'שיעור כתוב':'WRITTEN SHIUR'}</div>
                  <h2 id="shivti-written-title" dir="auto">{display.title}</h2>
                  <p className="sh-edition-credit">{lang==='he'?'עיבוד מתוך השיעור המוקלט, לא תמלול מילה במילה':'Adapted from the recorded shiur, not a word-for-word transcript.'}</p>
                </header>
                {display.sections.map((s,i)=><section className="sh-edition-chapter" key={i}>{s.heading&&<h3 dir="auto">{s.heading}</h3>}{s.paragraphs.map((p,j)=><p key={j}>{display.seferStyle?writtenEmphasis(p):p}</p>)}</section>)}
                {!!display.sources.length&&<section className="sh-edition-sources" aria-labelledby="shivti-sources-title">
                  <h3 id="shivti-sources-title">{lang==='he'?'מראי מקומות':'Mareh mekomos'}</h3>
                  <ul className="sh-edition-source-list">{display.sources.map((s,i)=><li key={i}>{s.href?<a href={s.href} target="_blank" rel="noopener noreferrer"><bdi>{s.label}</bdi>{' '}<bdi className="sh-source-site" lang="en">HebrewBooks ↗</bdi><span className="sh-visually-hidden"> {lang==='he'?'נפתח בכרטיסייה חדשה':'opens in a new tab'}</span></a>:<span><bdi>{s.label}</bdi></span>}</li>)}</ul>
                </section>}
              </article>
            </>}
          </>}
        </div>
      </aside>;
}
