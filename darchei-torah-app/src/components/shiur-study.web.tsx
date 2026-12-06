import { useEffect, useMemo, useRef, useState } from 'react';

type Source = { label: string; url?: string; verified?: boolean };
type Word = { text: string; startOffsetMs: number; endOffsetMs: number };
type Cue = { startMs: number; endMs: number; text: string; words?: Word[]; source?: Source };
type Edition = { title: string; sections: { heading?: string; body: string }[]; sources?: Source[]; pdf?: string };
type Packet = { status: 'ready' | 'excerpt'; recordingId: string; cues: Cue[]; written?: Partial<Record<'en'|'he',Edition>> };
type Props = { recordingId: string; position: () => number; playing: boolean; seek: (seconds: number) => void };
type TimedWord = Word & { left: number; right: number };

function locate<T>(items:T[],ms:number,start:(row:T)=>number,end:(row:T)=>number) {
  let l=0,r=items.length;
  while(l<r){const mid=(l+r)>>>1;if(start(items[mid])<=ms)l=mid+1;else r=mid;}
  return l>0&&ms<end(items[l-1])?l-1:-1;
}
function wordData(cue:Cue):TimedWord[] {
  if(!Array.isArray(cue.words))return [];
  const words:TimedWord[]=[];let cursor=0,previous=0;
  for(const w of cue.words){
    if(typeof w?.text!=='string'||!w.text||!Number.isSafeInteger(w.startOffsetMs)||!Number.isSafeInteger(w.endOffsetMs)||
      w.startOffsetMs<previous||w.endOffsetMs<=w.startOffsetMs||w.endOffsetMs>cue.endMs-cue.startMs)return [];
    const left=cue.text.indexOf(w.text,cursor);
    if(left<0||/[\p{L}\p{N}]/u.test(cue.text.slice(cursor,left)))return [];
    const right=left+w.text.length;words.push({...w,left,right});cursor=right;previous=w.endOffsetMs;
  }
  return /[\p{L}\p{N}]/u.test(cue.text.slice(cursor))?[]:words;
}
function hebrewBooks(source:Source){
  if(source.verified!==true||!source.url)return null;
  try{
    const u=new URL(source.url);
    return u.protocol==='https:'&&['hebrewbooks.org','www.hebrewbooks.org','beta.hebrewbooks.org'].includes(u.hostname)&&!u.port&&!u.username&&!u.password?u.href:null;
  } catch{return null;}
}
const searchKey=(value:string)=>value.normalize('NFKD').replace(/[\u0591-\u05C7\u0300-\u036F]/g,'').trim().toLowerCase();
function validate(value:unknown,recordingId:string):Packet|null {
  if(typeof value!=='object'||!value)return null;
  const p=value as Packet;
  if((p.status!=='ready'&&p.status!=='excerpt')||p.recordingId!==recordingId||!Array.isArray(p.cues)||!p.cues.length||p.cues.length>20000)return null;
  if(p.status==='excerpt'&&(p.written||p.cues.length>20))return null;
  let end=0;
  for(const c of p.cues){
    if(typeof c?.text!=='string'||!c.text.trim()||!Number.isSafeInteger(c.startMs)||!Number.isSafeInteger(c.endMs)||c.startMs<end||c.endMs<=c.startMs)return null;
    end=c.endMs;
  }
  return p;
}
function MarkedSource({source}:{source:Source}){
  const href=hebrewBooks(source);
  return href?<a href={href} target="_blank" rel="noreferrer noopener">{source.label} · HebrewBooks ↗</a>:<span>{source.label}</span>;
}
export function ShiurStudy({recordingId,position,playing,seek}:Props){
  const [packet,setPacket]=useState<Packet|null>(null),[loading,setLoading]=useState(false);
  const [tab,setTab]=useState<'follow'|'written'|'closed'>('closed');
  const [edition,setEdition]=useState<'en'|'he'>('en'),[query,setQuery]=useState(''),[follow,setFollow]=useState(true);
  const [current,setCurrent]=useState({row:-1,word:-1});
  const list=useRef<HTMLOListElement>(null),getPosition=useRef(position);
  getPosition.current=position;
  useEffect(()=>{
    setPacket(null);setTab('closed');setQuery('');setEdition('en');
  },[recordingId]);
  useEffect(()=>{
    if(tab==='closed'||!/^[-\w:]{1,180}$/.test(recordingId))return;
    const abort=new AbortController();setLoading(true);
    fetch('/shivti-transcripts/'+encodeURIComponent(recordingId)+'.json',{signal:abort.signal})
      .then(r=>r.ok&&r.headers.get('content-type')?.includes('application/json')?r.json():null)
      .then(data=>{if(!abort.signal.aborted)setPacket(validate(data,recordingId))})
      .catch(()=>{if(!abort.signal.aborted)setPacket(null)})
      .finally(()=>{if(!abort.signal.aborted)setLoading(false)});
    return ()=>abort.abort();
  // Switching between tabs does not reload the same saved packet.
  },[recordingId,tab==='closed']);
  const cues=useMemo(()=>packet?.cues.map(c=>({...c,timed:wordData(c)}))??[],[packet]);
  useEffect(()=>{
    if(tab!=='follow'||!cues.length)return;
    let raf=0,prevRow=-2,prevWord=-2;
    const tick=()=>{
      const time=getPosition.current()*1000;
      const row=Number.isFinite(time)?locate(cues,time,c=>c.startMs,c=>c.endMs):-1;
      const word=row<0?-1:locate(cues[row].timed,time-cues[row].startMs,w=>w.startOffsetMs,w=>w.endOffsetMs);
      if(row!==prevRow||word!==prevWord){prevRow=row;prevWord=word;setCurrent({row,word});}
      if(playing)raf=requestAnimationFrame(tick);
    };
    tick();return ()=>cancelAnimationFrame(raf);
  },[cues,tab,playing]);
  useEffect(()=>{
    if(!follow||query||tab!=='follow')return;
    const pane=list.current, row=pane?.querySelector<HTMLElement>('[data-current=true]');
    if(!pane||!row)return;
    const p=pane.getBoundingClientRect(),r=row.getBoundingClientRect();
    if(r.y<p.y||r.bottom>p.bottom){pane.scrollTop+=r.top-p.top-(pane.clientHeight-r.height)/2;}
  },[current.row,follow,query,tab]);
  const written=packet?.written?.[edition];
  const q=searchKey(query);
  const button={padding:'10px 14px',minHeight:44,borderRadius:10,border:'1px solid #dce4eb',color:'#086368',background:'white',cursor:'pointer',fontFamily:'inherit'} as const;
  const chosen = { ...button, background:'#086368',color:'#fff',borderColor:'#086368',fontWeight:700 } as const;
  return <section aria-label="Shivti study tools" style={{marginBlock:20,padding:16,border:'1px solid #dce4eb',borderRadius:16,color:'#172c44',background:'#fff',width:'100%',boxSizing:'border-box'}}>
    <div style={{color:'#086368',fontSize:11,letterSpacing:1.4,fontWeight:800,marginBottom:9}}>SHIVTI STUDY</div>
    <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
      <button style={tab==='follow'?chosen:button} aria-expanded={tab==='follow'} onClick={()=>setTab(tab==='follow'?'closed':'follow')}>Follow Along</button>
      {!!packet?.written&&<button style={tab==='written'?chosen:button} aria-expanded={tab==='written'} onClick={()=>setTab(tab==='written'?'closed':'written')}>Written Shiur</button>}
    </div>
    {tab!=='closed'&&!packet&&<p role="status">{loading?'Loading transcript…':'This shiur’s transcript isn’t ready yet.'}</p>}
    {tab==='follow'&&!!packet&&<>
      {packet.status==='excerpt'&&<aside aria-label="Transcript preview" style={{background:'#edf5f4',padding:'10px 12px',borderRadius:8,marginTop:12,fontSize:14,lineHeight:1.5}}>
        <strong>Transcript preview · 0:10–0:35</strong><br/>A short AI-assisted excerpt, not the complete shiur. Unclear words are marked. Select a line to listen from there.
      </aside>}
      <label style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:8,marginBlock:12,fontSize:14}}>Find in transcript <input type="search" value={query} onChange={e=>setQuery(e.target.value)} dir="auto" style={{padding:8,minWidth:0,maxWidth:'100%',border:'1px solid #dce4eb',borderRadius:8}}/></label>
      <label style={{fontSize:14}}><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/> Follow playback</label>
      {!!q&&!cues.some(c=>searchKey(c.text+' '+(c.source?.label??'')).includes(q))&&<p role="status">No matching lines.</p>}
      <ol ref={list} style={{listStyle:'none',marginBlock:10,padding:0,maxHeight:'45vh',overflowY:'auto'}}>
        {cues.map((cue,idx)=>{
          if(q&&!searchKey(cue.text+' '+(cue.source?.label??'')).includes(q))return null;
          const active=current.row===idx;
          let cursor=0;
          return <li key={cue.startMs} data-current={active} style={{display:'flex',gap:6,alignItems:'center',padding:6,borderRadius:7,background:active?'#d9f0e7':'transparent'}}>
            <button aria-current={active||undefined} style={{...button,textAlign:'start',border:0,background:'transparent',flex:1,minWidth:0,overflowWrap:'anywhere',lineHeight:1.65,fontSize:15,fontWeight:active&&cue.timed.length===0?700:400}} onClick={()=>seek(cue.startMs/1000)}>
              <span dir="ltr" style={{marginInlineEnd:8,color:'#086368',fontVariantNumeric:'tabular-nums'}}>{Math.floor(cue.startMs/60000)}:{String(Math.floor(cue.startMs/1000)%60).padStart(2,'0')}</span>
              <span dir="auto" style={{unicodeBidi:'isolate'}}>{cue.timed.map((word,index)=>{
                const start=cursor;cursor=word.right;
                return <span key={word.left}>{cue.text.slice(start,word.left)}<span
                  style={active&&index===current.word?{fontWeight:850,background:'#aadbc7'}:undefined}>{cue.text.slice(word.left,word.right)}</span></span>;
              })}{cue.text.slice(cursor)}</span>
            </button>
            {cue.source&&<div style={{fontSize:13}}><MarkedSource source={cue.source}/></div>}
          </li>;
        })}
      </ol>
    </>}
    {tab==='written'&&!!packet?.written&&<>
      {(['en','he'] as const).filter(l=>packet.written?.[l]).map(l=><button key={l} style={button} aria-pressed={edition===l} onClick={()=>setEdition(l)}>{l==='en'?'English':'עברית'}</button>)}
      {written&&<article dir={edition==='he'?'rtl':'ltr'} lang={edition}>
        <h2>{written.title}</h2><p>{edition==='he'?'מעובד מתוך השיעור המוקלט':'Adapted from the recorded shiur'}</p>
        {written.sections.map((s,i)=><section key={i}>{s.heading&&<h3>{s.heading}</h3>}<p>{s.body}</p></section>)}
        {written.sources?.map((source,i)=><p key={i}><MarkedSource source={source}/></p>)}
        {typeof written.pdf==='string'&&/^\/shivti-transcripts\/[\w-]+\.pdf$/.test(written.pdf)&&<a download href={written.pdf}>{edition==='he'?'הורדת PDF בעברית':'Download English PDF'}</a>}
      </article>}
    </>}
  </section>;
}
