import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { Link, usePathname } from 'expo-router';
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, memo, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { adminFetch, useAdminSession } from '@/components/admin-shell';
import { apiUrl } from '@/lib/api';
import { useListenerActions, useListenerPlayback, useListenerStatus, type ListenerRecording } from '@/components/listener-provider';
import { formatChapterTime, loadShiurInsights, loadShiurSourcesByRecording, type ShiurChapter, type ShiurChazara, type ShiurSourceRef } from '@/lib/shiur-insights';
import { mapSourcesToParagraphs, mapSourcesToTimedLines } from '@/lib/inline-sources';
import { SourceReaderModal } from '@/components/source-reader-modal';

const packetCache = new Map<string, Packet | null>();
const packetPending = new Map<string, Promise<Packet | null>>();

export function prefetchTranscript(recordingId: string): Promise<Packet | null> {
  if (!/^[-A-Za-z0-9_:]{1,180}$/.test(recordingId)) return Promise.resolve(null);
  if (packetCache.has(recordingId)) return Promise.resolve(packetCache.get(recordingId) ?? null);
  const existing = packetPending.get(recordingId);
  if (existing) return existing;
  const req = fetch('/shivti-transcripts/' + encodeURIComponent(recordingId) + '.json?v=2')
    .then(async (r) => {
      if (r.status === 404 || (r.ok && !r.headers.get('content-type')?.includes('application/json'))) {
        // Transcripts indexed from the original site (993 total) are not all
        // copied into this repo; fall back to its static transcript file.
        const alt = await fetch('https://shivtitorah.com/shivti-transcripts/' + encodeURIComponent(recordingId) + '.json').catch(() => null);
        if (!alt?.ok) return null;
        const parsedAlt = parsePacket(await alt.json(), recordingId);
        return parsedAlt?.status === 'excerpt' ? null : parsedAlt;
      }
      if (!r.ok) throw Error('Transcript fetch failed');
      const parsed = parsePacket(await r.json(), recordingId);
      return parsed?.status === 'excerpt' ? null : parsed;
    })
    .then((parsed) => {
      if (parsed?.words) groupCueLines(parsed.words);
      packetCache.set(recordingId, parsed);
      return parsed;
    })
    .finally(() => {
      packetPending.delete(recordingId);
    });
  packetPending.set(recordingId, req);
  return req;
}

type Source = {label: string; href?: string};
type Section = {heading?: string; paragraphs: string[]};
type Edition = {title: string; sections: Section[]; sources: Source[]; pdf?: string; seferStyle?: true};
type Speaker = 'rabbi'|'audience'|'unclear';
type Turn = {speaker: Speaker; text: string};
type Packet = {words?: Cue[]; status: 'ready'|'excerpt'|'draft'; paragraphs: string[]; turns?: Turn[]; written: Partial<Record<'en'|'he',Edition>>; writtenDraft?: Partial<Record<'en'|'he',Edition>>};
type StoryRange = { startSec: number; endSec: number; label?: string };
type StudyInfo = {recordingId: string; title: string; rabbi?: string; rabbiHref?: string; storyRange?: StoryRange; onPlay?: () => void};
type Props = StudyInfo & {startOpen?: boolean};
type Request = StudyInfo & {pathname: string; revision: number; trigger: HTMLElement|null};
type StudyController = {
  selectedId?: string;
  open: (info: StudyInfo, trigger?: unknown) => void;
  refresh: (info: StudyInfo) => void;
};
const StudyContext = createContext<StudyController>({open:()=>{},refresh:()=>{}});
export const useShiurStudy = () => useContext(StudyContext);
export function usePlayShiurForStudy() {
  const {activeRecording,isPlaying}=useListenerPlayback();
  const {play,resumePlayback}=useListenerActions();
  return (recording: ListenerRecording, queue: ListenerRecording[] = [recording]) => {
    if(activeRecording?.id===recording.id) {
      if(!isPlaying) resumePlayback();
    } else play(recording,queue);
  };
}
export function ShiurStudyProvider({children}: {children: ReactNode}) {
  const pathname=usePathname();
  const [request,setRequest]=useState<Request|null>(null);
  const nextRevision=useRef(0);
  const open=useCallback((info:StudyInfo, trigger?:unknown)=>{
    if(!hasFullTranscript(info.recordingId))return;
    const targetPath=typeof window!=='undefined'?window.location.pathname:pathname;
    const element=typeof HTMLElement!=='undefined'&&trigger instanceof HTMLElement?trigger:
      typeof document!=='undefined'&&typeof HTMLElement!=='undefined'&&document.activeElement instanceof HTMLElement?document.activeElement:null;
    setRequest({...info,pathname:targetPath,revision:++nextRevision.current,trigger:element});
  },[pathname]);
  const refresh=useCallback((info:StudyInfo)=>{
    setRequest(current=>current?.recordingId===info.recordingId&&
      (current.title!==info.title||current.rabbi!==info.rabbi||current.rabbiHref!==info.rabbiHref||current.onPlay!==info.onPlay||current.storyRange?.startSec!==info.storyRange?.startSec||current.storyRange?.endSec!==info.storyRange?.endSec)
      ? {...current,...info}:current);
  },[]);
  useEffect(()=>{
    const targetPath=typeof window!=='undefined'?window.location.pathname:pathname;
    setRequest(current=>{
      if(!current)return null;
      if(current.pathname===targetPath)return current;
      const recPrefix='/recordings/'+encodeURIComponent(current.recordingId);
      if(targetPath===recPrefix || targetPath==='/recordings/'+current.recordingId)return current;
      return null;
    });
  },[pathname]);
  const selected=request;
  const close=useCallback(()=>{
    setRequest(null);
    if(selected?.trigger?.isConnected)selected.trigger.focus();
  },[selected]);
  const styleElement = useMemo(() => <style>{styles}</style>, []);
  const contextValue = useMemo(() => ({selectedId:selected?.recordingId,open,refresh}), [selected?.recordingId,open,refresh]);
  return <StudyContext.Provider value={contextValue}>
    {children}
    {styleElement}
    {selected&&typeof document!=='undefined'&&createPortal(<ShiurStudyDrawer key={selected.revision} {...selected} onClose={close}/>,document.body)}
  </StudyContext.Provider>;
}
type Mode = 'transcript'|'written'|'chazara';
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
  const latin=(text.match(/\p{Script=Latin}/gu)||[]).length;
  const rtl=(text.match(/[\p{Script=Hebrew}\p{Script=Arabic}]/gu)||[]).length;
  // Keep every transcript paragraph strictly LTR (including punctuation) unless it is purely Hebrew/Arabic.
  const base: 'ltr'|'rtl' = latin === 0 && rtl > 0 ? 'rtl' : 'ltr';
  const mixed = spans.some(span => span.direction === 'rtl') && spans.some(span => span.direction === 'ltr');
  return {base, spans: mixed ? spans : []};
}
type Cue = {word:string; start:number; end:number; paragraphIndex:number};

function readCues(value:unknown, paragraphs:string[], timeUnit?:unknown):Cue[] | undefined {
  if (!Array.isArray(value) || !value.length) return;
  const scale = timeUnit === 'ms' || timeUnit === 'milliseconds' ? 0.001 : 1;
  const cues:Cue[]=[];
  const lines=paragraphs.map(()=>[] as string[]);
  let previousStart=0;
  let previousParagraph=0;
  for (const item of value) {
    if (!isRecord(item)) return;
    const {word,start,end,paragraphIndex}=item;
    if (typeof word!=='string' || !word.trim() ||
        typeof start!=='number' || typeof end!=='number' ||
        !Number.isFinite(start) || !Number.isFinite(end) || start<0 || end<start ||
        typeof paragraphIndex!=='number' || !Number.isInteger(paragraphIndex) ||
        paragraphIndex<previousParagraph || paragraphIndex>=lines.length) return;
    const s = Math.max(start * scale, previousStart);
    const e = Math.max(end * scale, s + 0.01);
    lines[paragraphIndex].push(word);
    cues.push({word,start:s,end:e,paragraphIndex});
    previousStart=s;
    previousParagraph=paragraphIndex;
  }
  const norm = (s:string) => s.replace(/\s+/gu,' ').trim();
  if (lines.every((line,i)=>norm(line.join(' '))===norm(paragraphs[i]))) return cues;
}

const lineCache = new WeakMap<Cue[], Cue[][][]>();

function hasHebrewChar(word: string): boolean {
  for (let i = 0; i < word.length; i++) {
    const code = word.charCodeAt(i);
    if (code >= 0x0590 && code <= 0x05ff) return true;
  }
  return false;
}

function endsSentence(word: string): boolean {
  for (let i = word.length - 1; i >= 0; i--) {
    const code = word.charCodeAt(i);
    // Skip trailing quotes/brackets: " ' ” ’ » ) ]
    if (code === 34 || code === 39 || code === 8221 || code === 8217 || code === 187 || code === 41 || code === 93) continue;
    return code === 46 || code === 33 || code === 63 || code === 8230 || code === 0x05c3;
  }
  return false;
}

function groupCueLines(cues: Cue[]): Cue[][][] {
  const cached = lineCache.get(cues);
  if (cached) return cached;
  const grouped: Cue[][][] = [];
  for (let index = 0; index < cues.length; index++) {
    const cue = cues[index];
    const line = grouped[cue.paragraphIndex] ??= [];
    const previous = cues[index - 1];
    const continues = line.length > 0 && hasHebrewChar(cue.word) && hasHebrewChar(previous.word)
      && cue.start < previous.end + 2 && !endsSentence(previous.word);
    if (continues) line[line.length - 1].push(cue);
    else line.push([cue]);
  }
  lineCache.set(cues, grouped);
  return grouped;
}

function splitEdgePunct(word: string): [string, string, string] {
  const match = word.match(/^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u);
  if (!match || !match[2]) return ['', word, ''];
  return [match[1], match[2], match[3]];
}

function InlineSourceBar({sources,lang='en',onOpen}:{sources:ShiurSourceRef[];lang?:'en'|'he';onOpen:(src:ShiurSourceRef)=>void}) {
  if (!sources.length) return null;
  return <div className="sh-inline-source-bar" dir={lang==='he'?'rtl':'ltr'} aria-label={lang==='he'?'מקור שהוזכר כאן':'Source mentioned here'}>
    {sources.map((src,idx)=><button key={`${src.ref}-${idx}`} type="button" className="sh-inline-source-pill" onClick={e=>{e.stopPropagation();onOpen(src);}} title={lang==='he'?'לחץ למקור עם תרגום מילה במילה':'Open source with word-by-word interlinear translation'}>
      <span className="sh-inline-source-icon" aria-hidden="true">📖</span>
      <bdi>{lang==='he' && src.heRef ? src.heRef : src.label}</bdi>
      <small>{typeof src.startSec==='number'&&src.startSec>0?formatChapterTime(src.startSec):lang==='he'?'מקור':'Source'}</small>
    </button>)}
  </div>;
}

function TimedTranscript({cues,recordingId,onPlay,followAudio,onUserScroll,syncNonce,chapters,sources,onOpenSource,storyRange}:{cues:Cue[];recordingId:string;onPlay?:()=>void;followAudio:boolean;onUserScroll:()=>void;syncNonce:number;chapters?:ShiurChapter[];sources?:ShiurSourceRef[];onOpenSource:(src:ShiurSourceRef)=>void;storyRange?:StoryRange|null}) {
  const {activeRecording}=useListenerPlayback();
  const {player}=useListenerStatus();
  const root=useRef<HTMLDivElement>(null);
  const selected=activeRecording?.id===recordingId;
  const pendingSeek=useRef<number|null>(null);
  const followRef=useRef(followAudio);
  followRef.current=followAudio;
  const lines=useMemo(()=>groupCueLines(cues),[cues]);

  const [shown,setShown]=useState(12);
  useEffect(()=>{
    if (lines.length<=12) { setShown(lines.length); return; }
    setShown(12);
    const delay = storyRange ? 160 : 48;
    const timer=setTimeout(()=>setShown(lines.length),delay);
    return ()=>clearTimeout(timer);
  },[lines.length, storyRange?.startSec, storyRange?.endSec]);

  const scrolledStoryRef=useRef('');
  useEffect(()=>{
    if (!storyRange || shown < lines.length) return;
    const key = `${recordingId}:${storyRange.startSec}:${storyRange.endSec}`;
    if (scrolledStoryRef.current === key) return;
    const timer = setTimeout(()=>{
      const el = root.current?.querySelector('.sh-story-start') as HTMLElement | null;
      if (el) {
        scrolledStoryRef.current = key;
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 120);
    return () => clearTimeout(timer);
  },[recordingId, storyRange?.startSec, storyRange?.endSec, shown, lines.length]);

  useEffect(()=>{
    if (selected && pendingSeek.current!==null) {
      const target=pendingSeek.current;
      pendingSeek.current=null;
      void player.seekTo(target);
      player.play();
    }
  },[player,selected]);

  const handleClick=useCallback((event:React.MouseEvent<HTMLDivElement>)=>{
    const target=(event.target as HTMLElement|null)?.closest('button[data-s],button[data-chapter-s]') as HTMLButtonElement|null;
    if (!target) return;
    const start=Number(target.dataset.s ?? target.dataset.chapterS);
    if (!Number.isFinite(start)) return;
    if (!selected) {
      if (!onPlay) return;
      pendingSeek.current=start;
      onPlay();
      return;
    }
    void player.seekTo(start);
    player.play();
  },[onPlay,player,selected]);

  useEffect(()=>{
    const container=root.current;
    if (!container || !selected) return;
    const nodes=container.querySelectorAll('p button[data-s]');
    const panel=container.closest<HTMLElement>('.sh-body');
    const onManualScroll=()=>onUserScroll();
    panel?.addEventListener('wheel',onManualScroll,{passive:true});
    panel?.addEventListener('touchmove',onManualScroll,{passive:true});
    let current=-1;
    let activeLine:HTMLElement|null=null;
    let lastTime=-1;
    let forceScroll=syncNonce>0;
    let frame=0;
    function sync(){
      const time=player.currentTime;
      const jumped=lastTime>=0 && Math.abs(time-lastTime)>1.2;
      lastTime=time;
      let low=0, high=cues.length;
      while (low<high) {
        const mid=Math.floor((low+high)/2);
        if (cues[mid].start<=time) low=mid+1;
        else high=mid;
      }
      const prev=low>0 ? cues[low-1] : undefined;
      const index=prev && time <= prev.end + 2.5 ? low-1 : -1;
      if (index!==current || forceScroll || jumped) {
        if (index!==current) {
          nodes[current]?.removeAttribute('aria-current');
          activeLine?.removeAttribute('data-sync-line');
          current=index;
          const node=nodes[index];
          if (node) {
            node.setAttribute('aria-current','true');
            activeLine=node.closest('p');
            activeLine?.setAttribute('data-sync-line','true');
          } else {
            activeLine=null;
          }
        }
        const node=nodes[current];
        if (node && panel && (followRef.current || forceScroll || jumped)) {
          forceScroll=false;
          const rect=node.getBoundingClientRect();
          const view=panel.getBoundingClientRect();
          if (rect.top<view.top+16 || rect.bottom>view.bottom-24) {
            panel.scrollTop+=rect.top-view.top-view.height*0.36;
          }
        }
      }
      frame=requestAnimationFrame(sync);
    }
    frame=requestAnimationFrame(sync);
    return ()=>{
      cancelAnimationFrame(frame);
      panel?.removeEventListener('wheel',onManualScroll);
      panel?.removeEventListener('touchmove',onManualScroll);
      nodes[current]?.removeAttribute('aria-current');
      activeLine?.removeAttribute('data-sync-line');
    };
  },[cues,onUserScroll,player,selected,shown,syncNonce]);

  const chapterMarkers = useMemo(() => {
    const map = new Map<number, ShiurChapter>();
    if (!chapters?.length || !lines.length) return map;
    let nextIdx = 0;
    for (let i = 0; i < lines.length && nextIdx < chapters.length; i++) {
      const lineStart = lines[i][0]?.[0]?.start ?? 0;
      const lineEnd = lines[i][lines[i].length - 1]?.at(-1)?.end ?? lineStart;
      while (nextIdx < chapters.length && (chapters[nextIdx].startSec <= lineEnd + 0.5 || chapters[nextIdx].startSec <= lineStart + 1.5)) {
        if (!map.has(i)) map.set(i, chapters[nextIdx]);
        nextIdx += 1;
      }
    }
    return map;
  }, [chapters, lines]);

  const lineBounds = useMemo(() => lines.map(line => ({
    start: line[0]?.[0]?.start ?? 0,
    end: line[line.length - 1]?.at(-1)?.end ?? (line[0]?.[0]?.start ?? 0),
  })), [lines]);

  const sourceMarkers = useMemo(() => {
    if (!sources?.length || !lineBounds.length) return new Map<number, ShiurSourceRef[]>();
    return mapSourcesToTimedLines(sources, lineBounds);
  }, [sources, lineBounds]);

  const storySpan = useMemo(() => {
    if (!storyRange || !lineBounds.length) return null;
    let first = -1;
    let last = -1;
    for (let i = 0; i < lineBounds.length; i++) {
      const b = lineBounds[i];
      if (b.end >= storyRange.startSec && b.start <= storyRange.endSec) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0) return null;
    return { first, last };
  }, [storyRange?.startSec, storyRange?.endSec, lineBounds]);

  return <div ref={root} className="sh-timed" onClick={handleClick}>
    {lines.slice(0,shown).map((line,i)=>{
      const ch = chapterMarkers.get(i);
      const lineSources = sourceMarkers.get(i);
      const inStory = storySpan !== null && i >= storySpan.first && i <= storySpan.last;
      const isStoryStart = storySpan !== null && i === storySpan.first;
      const isStoryEnd = storySpan !== null && i === storySpan.last;
      const hasLatin = line.some(phrase => phrase.some(c => /\p{Script=Latin}/u.test(c.word)));
      const pDir: 'ltr'|'rtl' = hasLatin ? 'ltr' : 'rtl';
      return <Fragment key={i}>
      {ch && (
        <h3 className="sh-chapter-heading">
          <button type="button" data-chapter-s={ch.startSec} disabled={!selected && !onPlay}>
            <small>{formatChapterTime(ch.startSec)}</small>
            <span>{ch.label}</span>
          </button>
        </h3>
      )}
      {isStoryStart && storyRange && (
        <div className="sh-story-marker sh-story-start">
          <span>STORY STARTS · {formatChapterTime(storyRange.startSec)}</span>
        </div>
      )}
      <p dir={pDir} className={inStory ? 'sh-story-line' : undefined}>
      {line.map((phrase,j)=>{
        const isHeb = hasHebrewChar(phrase[0].word);
        if (!isHeb || pDir === 'rtl') {
          return <Fragment key={j}>
            {j>0 && ' '}
            <bdi dir={isHeb?'rtl':'ltr'}>
              {phrase.map(({word,start},k)=><Fragment key={k}>
                {k>0 && ' '}
                <button type="button" data-s={start} disabled={!selected && !onPlay}>{word}</button>
              </Fragment>)}
            </bdi>
          </Fragment>;
        }
        const [firstLead, firstCore, firstTrail] = splitEdgePunct(phrase[0].word);
        const [lastLead, lastCore, lastTrail] = splitEdgePunct(phrase[phrase.length - 1].word);
        return <Fragment key={j}>
          {j>0 && ' '}
          {firstLead && <bdi dir="ltr">{firstLead}</bdi>}
          <bdi dir="rtl">
            {phrase.map(({word,start},k)=>{
              const displayWord = phrase.length === 1
                ? firstCore
                : k === 0
                  ? firstCore + firstTrail
                  : k === phrase.length - 1
                    ? lastLead + lastCore
                    : word;
              return <Fragment key={k}>
                {k>0 && ' '}
                <button type="button" data-s={start} disabled={!selected && !onPlay}>{displayWord}</button>
              </Fragment>;
            })}
          </bdi>
          {(phrase.length === 1 ? firstTrail : lastTrail) && <bdi dir="ltr">{phrase.length === 1 ? firstTrail : lastTrail}</bdi>}
        </Fragment>;
      })}
    </p>
    {isStoryEnd && storyRange && (
      <div className="sh-story-marker sh-story-end">
        <span>STORY ENDS · {formatChapterTime(storyRange.endSec)}</span>
      </div>
    )}
    {lineSources&&<InlineSourceBar sources={lineSources} onOpen={onOpenSource}/>}
    </Fragment>;})}
  </div>;
}

const TranscriptParagraph=memo(function TranscriptParagraph({text}: {text: string}) {
  const {base, spans} = transcriptRuns(text);
  if (!spans.length) return <p dir={base}>{text}</p>;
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
});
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
  return {words:readCues(v.words,v.paragraphs,v.timeUnit),status:v.status,paragraphs:v.paragraphs,turns:parseTurns(v.turns,v.paragraphs),written,writtenDraft};
}
type LiveEdition = {id:string; lang:'en'|'he'; revision:string; edition:Edition; directPdf:boolean};
function parseLiveEdition(v:unknown,id:string,lang:'en'|'he'):LiveEdition|null {
  if(!isRecord(v)||v.recordingId!==id||v.lang!==lang||typeof v.revision!=='string'||!/^[a-f0-9]{64}$/.test(v.revision)||!isRecord(v.edition)||typeof v.unreviewed!=='boolean')return null;
  const fields={...v.edition,reviewed:!v.unreviewed};
  const edition=v.unreviewed?parseWrittenDraft(fields,id,lang):parseEdition(fields,id,lang);
  return edition?{id,lang,revision:v.revision,edition,directPdf:v.directPdf===true}:null;
}
const styles=`
  .sh-admin-edit{margin:8px 0 16px}.sh-admin-edit textarea{width:100%;min-height:9rem;font:inherit;padding:.6rem;border:1px solid #b0c6cf;border-radius:8px}.sh-admin-edit>div{display:flex;flex-wrap:wrap;gap:.5rem}
  .sh-launch{appearance:none;display:inline-flex;align-items:center;gap:.65rem;border:1px solid #dce4eb;border-radius:.8rem;background:#edf5f4;color:#086368;font:700 15px system-ui;padding:.66rem .95rem;min-height:44px;cursor:pointer;margin:0}
  .sh-unavailable{font:15px system-ui;color:#526479;margin:0;padding:.66rem 0}
  .sh-drawer{position:fixed;inset:0;z-index:950;width:100vw;height:100dvh;box-sizing:border-box;display:flex;flex-direction:column;background:#fff;color:#172c44;font:15px system-ui;border:0}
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

  .sh-drawer[data-reading-mode=written]{width:100vw}
  .sh-body[data-written-ready=true]{background:#f5f8f8;padding:0 0 calc(22px + env(safe-area-inset-bottom));scroll-padding-top:68px}
  .sh-edition-tools{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:9px;flex-wrap:wrap;padding:9px clamp(14px,4vw,27px);background:#f8fbfb;border-bottom:1px solid #dce4eb}
  .sh-edition-languages{display:flex;align-items:center;gap:4px;padding:2px;background:#edf3f3;border-radius:11px}
  .sh-edition-languages .sh-control{border-color:transparent;padding-inline:.7rem}
  .sh-edition-languages .sh-control:not([aria-pressed=true]){background:transparent}
  .sh-download{display:inline-flex;align-items:center;gap:6px;min-height:44px;border:1px solid #bad0d0;border-radius:9px;padding:.3rem .65rem;background:#fff;color:#086368;font:700 .87rem system-ui;text-decoration:none}
  .sh-download:hover{background:#edf5f4;text-decoration:underline;text-underline-offset:3px}
  .sh-export-menu{position:relative;display:inline-block}
  .sh-export-menu>summary{list-style:none;cursor:pointer;user-select:none}
  .sh-export-menu>summary::-webkit-details-marker{display:none}
  .sh-export-menu[open]>summary{background:var(--tint);border-color:var(--accent)}
  .sh-export-list{position:absolute;inset-inline-end:0;top:calc(100% + 6px);z-index:20;min-width:210px;background:var(--page);border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 28px #0a1f3626;padding:6px;display:flex;flex-direction:column;gap:2px}
  .sh-export-list button,.sh-export-list a{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;min-height:40px;padding:8px 11px;border:0;border-radius:8px;background:transparent;color:var(--ink);font:600 13px system-ui;text-decoration:none;text-align:start;cursor:pointer}
  .sh-export-list button:hover,.sh-export-list a:hover{background:var(--tint);color:var(--accent)}
  .sh-export-list small{display:block;font:400 11px system-ui;color:var(--muted);padding:4px 11px 2px}
  .sh-body article bdi{unicode-bidi:isolate}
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
  .sh-source-row-btn{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;width:100%;padding:.72rem .55rem;margin-inline:-.55rem;border:0;border-radius:9px;background:transparent;color:var(--ink);font:600 .94rem/1.4 system-ui;text-align:start;cursor:pointer;box-sizing:content-box}
  .sh-source-row-btn:hover{background:var(--tint)}
  .sh-source-row-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font:650 .76rem system-ui;color:var(--accent)}
  .sh-source-row-sub{display:block;font:400 .78rem/1.35 system-ui;color:var(--muted);margin-top:2px}
  .sh-source-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:var(--tint);color:var(--accent);font:700 .74rem system-ui;white-space:nowrap}
  .sh-edition-sources-jump{appearance:none;display:inline-flex;align-items:center;gap:6px;margin-top:10px;padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:var(--soft);color:var(--accent);font:700 .8rem system-ui;cursor:pointer}
  .sh-edition-sources-jump:hover{background:var(--tint);border-color:var(--accent)}
  .sh-source-inline-card{margin-bottom:20px;padding:12px 14px;border-radius:12px;background:var(--soft);border:1px solid var(--line)}
  .sh-source-inline-card h4{margin:0 0 8px;font:800 .78rem system-ui;letter-spacing:.06em;text-transform:uppercase;color:var(--accent)}
  .sh-source-pill-list{display:flex;flex-wrap:wrap;gap:7px}
  .sh-source-pill-btn{appearance:none;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;border:1px solid var(--line);background:var(--page);color:var(--ink);font:650 .82rem system-ui;cursor:pointer;text-align:start}
  .sh-source-pill-btn:hover{background:var(--tint);border-color:var(--accent);color:var(--accent)}
  .sh-source-pill-btn small{color:var(--accent);font:750 .72rem system-ui;opacity:.9}
  .sh-inline-source-bar{display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 14px;padding:0}
  .sh-inline-source-pill{appearance:none;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;border:1px solid var(--line);background:var(--soft);color:var(--accent);font:650 .78rem/1.3 system-ui;cursor:pointer;text-align:start;max-width:100%}
  .sh-inline-source-pill:hover{background:var(--tint);border-color:var(--accent)}
  .sh-inline-source-icon{font-size:.82rem;line-height:1;flex:none}
  .sh-inline-source-pill bdi{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .sh-inline-source-pill small{color:var(--muted);font:700 .7rem system-ui;font-variant-numeric:tabular-nums;flex:none}
  .sh-chazara-pills button{font:600 12.5px system-ui;background:var(--soft);border:1px solid var(--accent);color:var(--accent);padding:4px 9px;border-radius:8px;cursor:pointer}
  .sh-chazara-pills button:hover{background:var(--tint)}
  .sh-visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
  .sh-source-site{white-space:nowrap}
  @media(max-width:520px){.sh-drawer{border-inline-start:0}.sh-head,.sh-body{padding-inline:16px}.sh-body[data-written-ready=true]{padding-inline:0}.sh-edition{width:calc(100% - 22px);margin-block-start:12px}}
.sh-drawer{
 --ink:#183043;--muted:#52667a;--page:#fff;--soft:#f1f6f7;--line:#dae6ea;--accent:#006b67;--tint:#dff5ef;
 background:var(--page);color:var(--ink);width:100vw;container:study / inline-size;
 border:0;box-shadow:none;overflow:hidden;isolation:isolate
}
.sh-drawer[data-paper=paper]{--page:#fcf6e8;--soft:#f5ebd8;--line:#e4d9c2;--ink:#403224;--muted:#715d44;--accent:#765029;--tint:#f5e4c6}
.sh-drawer[data-paper=night]{color-scheme:dark;--page:#101e2b;--soft:#192d3d;--line:#304757;--ink:#e3edf1;--muted:#afc2d2;--accent:#7ce3d0;--tint:#1c4047}
.sh-drawer[data-wide=true]{width:100vw}
.sh-drawer button{cursor:pointer;font-family:system-ui;touch-action:manipulation}
.sh-drawer button:disabled{opacity:.4;cursor:default}
.sh-drawer :focus-visible{outline:2px solid #40bebb;outline-offset:-2px}
.sh-head{position:relative;background:radial-gradient(ellipse at 100% 0%,#177478,transparent 57%),linear-gradient(115deg,#0a1f36,#0e394a);color:#fff;padding:calc(12px + env(safe-area-inset-top)) clamp(16px,5cqw,38px) 16px;border:0;overflow:auto;flex:none;max-height:40%}
.sh-head:before{content:"";pointer-events:none;position:absolute;inset:0;background:repeating-radial-gradient(ellipse at 108% 125%,transparent 0 13px,#acfff51f 14px,transparent 15px);mask-image:linear-gradient(105deg,transparent 42%,#000)}
.sh-head>*{position:relative;max-width:850px;margin-inline:auto}
.sh-top,.sh-kicker,.sh-controls,.sh-controls button,.sh-bar,.sh-bar button,.sh-pop button,.sh-foot div,.sh-foot button,.sh-find,.sh-type{display:flex;align-items:center;gap:8px}
.sh-kicker{color:#f3fcff;letter-spacing:.19em;font-size:11px;margin-right:auto}
.sh-kicker span{color:#92e6d3;font-weight:550}
.sh-kicker svg{color:#88eed3;width:24px;height:24px;margin-right:3px}
.sh-top button{display:grid;place-items:center;background:#ffffff10;border:1px solid #ffffff2b;color:white;min-width:38px;width:38px;height:38px;min-height:38px;border-radius:13px}
.sh-top button:hover,.sh-controls button:hover{background:#ffffff25}
.sh-title{font:500 clamp(23px,5cqw,34px)/1.17 Georgia,serif;margin-block:8px 4px;letter-spacing:-.02em;text-align:left}
.sh-audio-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px max(14px,calc((100% - 840px)/2));background:#102b45;color:#f5f8ff;border-top:1px solid #264761;flex:none}
.sh-audio-bar button{background:#1c4463;color:#f5f8ff;border:1px solid #38607e;border-radius:999px;min-height:32px;padding:0 11px;font:700 12px system-ui;cursor:pointer}
.sh-audio-bar button.sh-audio-play{background:#159b95;border-color:#49b4af;color:#fff;padding:0 14px}
.sh-audio-bar small{color:#b8dcd4;font:600 12px system-ui;font-variant-numeric:tabular-nums;margin-left:auto}
.sh-byline,.sh-byline a{font:500 14px/1.45 system-ui;color:#c9e7eb}
.sh-controls{flex-wrap:nowrap;margin-top:16px;gap:4px;background:#00142859;border-radius:15px;padding:4px}
.sh-controls button{flex:1;justify-content:center;border:0;min-height:41px;border-radius:11px;background:transparent;color:#ddedf2;padding:4px;font-size:14px;line-height:1.3}
.sh-controls button[aria-pressed=true]{background:#f5ffff;color:#095556;box-shadow:0 2px 8px #00142855}
.sh-bar,.sh-foot,.sh-pop{background:var(--page);border-bottom:1px solid var(--line);padding:5px max(14px,calc((100% - 840px)/2));gap:5px;flex:none}
.sh-bar button,.sh-foot button,.sh-pop button{border:0;color:var(--muted);background:transparent;font-size:13px;font-weight:600;justify-content:center;padding:0 11px;min-height:39px;border-radius:10px}
.sh-bar button:hover,.sh-pop button:hover,.sh-foot button:hover,.sh-bar button[aria-expanded=true],.sh-pop button[aria-pressed=true],.sh-save[aria-pressed=true]{background:var(--tint);color:var(--accent)}
.sh-bar b{font: bold 19px Georgia}
.sh-bar .sh-save{margin-left:auto}
.sh-save[aria-pressed=true] svg{fill:currentColor}
.sh-pop{background:var(--soft);overflow:auto;max-height:25%;overscroll-behavior:contain}
.sh-find input{background:var(--page);color:var(--ink);font:16px system-ui;border-radius:10px;border:1px solid var(--line);padding:9px;min-width:0;flex:1}
.sh-find small,.sh-type small,.sh-outline small,.sh-foot small{font:600 12px system-ui;color:var(--muted);font-variant-numeric:tabular-nums}
.sh-find button{padding:0;min-width:32px}
.sh-outline button{width:100%;justify-content:flex-start;text-align:start;color:var(--ink);gap:14px}
.sh-outline span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sh-type{flex-wrap:wrap;justify-content:center}
.sh-type button{text-transform:capitalize}
.sh-body,.sh-body[data-written-ready=true]{flex:1;scrollbar-width:thin;scrollbar-color:var(--line) transparent;background:var(--page);color:var(--ink);overflow-anchor:none;font:19px/1.77 Georgia,"Noto Serif Hebrew",serif;padding:0 0 20px;overscroll-behavior:contain}
.sh-body>article,.sh-body>p,.sh-body>div[role=status]{width:calc(100% - clamp(36px,11cqw,96px));max-width:68ch;margin:22px auto}
.sh-body>article{padding:0;box-shadow:none;border:none;background:none;color:inherit}
.sh-drawer .sh-timed button{display:inline-block;direction:inherit;font:inherit;line-height:1.4;padding:0;margin:0;border:0;color:inherit;background:transparent;border-radius:4px}
  .sh-timed button:enabled:hover{text-decoration:underline;text-underline-offset:3px}
  .sh-drawer .sh-timed button[aria-current]{background:#ffdc70;color:#172b32;box-shadow:0 0 0 2px #ffdc70}
  .sh-drawer .sh-timed p[data-sync-line="true"]{background:var(--soft);border-radius:8px;padding:4px 8px;margin-inline:-8px}
  .sh-sync-pill{display:inline-flex;align-items:center;gap:6px;background:var(--soft);color:var(--ink);border-radius:999px;padding:0 10px;min-height:32px;font:650 12px system-ui;margin-left:4px}
  .sh-sync-pill[aria-pressed="true"]{background:var(--tint);color:var(--accent)}
  .sh-sync-dot{width:7px;height:7px;border-radius:50%;background:currentColor}
  .sh-body article p{text-align:start;margin-block:0 1.1em;white-space:pre-line}
.sh-body article [dir=rtl],.sh-body .sh-edition[lang=he]{font-family:"Noto Serif Hebrew",David,"Times New Roman",serif;line-height:1.82}
.sh-body .sh-edition[lang=he]{font-size:1.1em}
.sh-body .sh-note,.sh-body .sh-written-draft{font:13px/1.48 system-ui;padding:10px 14px;border-radius:12px}
.sh-body .sh-note strong{display:inline;margin-right:5px}
.sh-question{padding:12px 18px;background:var(--soft);border-inline-start:3px solid var(--accent);border-radius:10px;margin-bottom:1em}
.sh-question p:last-child{margin-bottom:0}
.sh-speaker,.sh-speaker[data-audience=true]{font:700 12px system-ui;color:var(--accent);background:var(--tint);margin:0 0 8px;padding:4px 10px}
.sh-edition-tools{position:static;background:var(--page);border-color:var(--line);padding-inline:5cqw}
.sh-edition-languages,.sh-edition-sources{background:var(--soft)}
.sh-edition-tools .sh-control:not([aria-pressed=true]),.sh-edition-header .sh-edition-credit,.sh-edition-source-list{color:var(--muted)}
.sh-edition-kicker,.sh-edition-source-list a,.sh-body .sh-download{color:var(--accent)}
.sh-body .sh-download{background:var(--soft);border-color:var(--line)}
.sh-edition-header,.sh-edition-chapter+.sh-edition-chapter{border-color:var(--line)}
.sh-body [data-match=true]{background:var(--tint);box-shadow:0 0 0 5px var(--tint);border-radius:4px}
::highlight(shivti-hit){background:#ffda74;color:#202a36}
.sh-foot{border:0;border-top:1px solid var(--line);padding-block:2px max(3px,env(safe-area-inset-bottom))}
.sh-foot input{display:block;width:100%;margin:0;height:18px;accent-color:var(--accent);cursor:pointer}
.sh-foot small{margin-right:auto}
.sh-foot button{color:var(--accent);min-height:32px;padding:3px 7px}
@container study (max-width:450px){
 .sh-bar{gap:1px;padding-inline:8px}.sh-bar button,.sh-type button{padding-inline:7px;gap:5px}.sh-bar button span{display:none}
 .sh-find{gap:2px;padding-inline:7px}.sh-find small{font-size:11px}
 .sh-controls button{gap:5px;font-size:13px}.sh-controls button svg{width:16px}
 .sh-type{gap:2px;padding-inline:4px}
}
@media(max-width:640px){
 .sh-head{padding:calc(8px + env(safe-area-inset-top)) 14px 8px!important;max-height:none!important}
 .sh-top{float:right;margin-left:8px}
 .sh-top .sh-kicker,.sh-byline{display:none!important}
 .sh-top button{width:34px;min-width:34px;height:34px;min-height:34px;border-radius:10px}
 .sh-title{font-size:16px!important;line-height:34px!important;margin:0 42px 0 0!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .sh-controls{clear:both;margin-top:8px!important;padding:3px!important;border-radius:12px!important}
 .sh-controls button{min-height:34px!important;font-size:13px!important;padding:3px 6px!important}
 .sh-bar{padding:4px 8px!important;gap:4px!important;overflow-x:auto;flex-wrap:nowrap;-webkit-overflow-scrolling:touch;scrollbar-width:none}
 .sh-bar::-webkit-scrollbar{display:none}
 .sh-bar button{min-height:36px!important;padding:0 10px!important;font-size:12px!important;white-space:nowrap!important;flex:0 0 auto!important}
 .sh-bar button span:not(.sh-sync-dot){display:none!important}
 .sh-sync-pill{min-height:30px!important;padding:0 9px!important;font-size:11px!important;white-space:nowrap;flex:none}
 .sh-sync-dot{display:inline-block!important}
 .sh-foot{display:none!important}
 .sh-body>article,.sh-body>p,.sh-body>div[role=status]{width:calc(100% - 28px)!important;margin:14px auto!important}
 .sh-body .sh-note,.sh-body .sh-written-draft{font-size:11.5px!important;line-height:1.38!important;padding:7px 10px!important;margin-block:0 12px!important}
 .sh-body{font-size:17px;line-height:1.68}
}
@media(max-width:590px){.sh-expand{display:none!important}}
@media(max-height:610px){
 .sh-head{padding:4px 12px 6px;max-height:32%}.sh-title{font-size:18px;margin-block:3px}.sh-controls{margin-top:4px}.sh-top .sh-kicker,.sh-byline{display:none}
 .sh-top{float:right;margin-left:6px}.sh-controls{clear:both}.sh-foot div{min-height:26px}.sh-foot button{min-height:26px}
}
@media(max-height:510px){
 .sh-head{max-height:27%}.sh-bar{padding-block:1px}.sh-bar button{min-height:32px}
 .sh-foot div{display:none}.sh-pop{max-height:20%}
}
@media print{
 body.sh-printing > :not(#shivti-study-drawer),body:has(#shivti-study-drawer) > :not(#shivti-study-drawer){display:none!important}
 #shivti-study-drawer{position:static!important;inset:auto!important;width:100%!important;height:auto!important;overflow:visible!important;padding:0!important;--page:#fff;--ink:#111;--muted:#444;--soft:#fff;--tint:#eee}
 #shivti-study-drawer[data-reading-mode="written"] .sh-head{display:none!important}
 #shivti-study-drawer .sh-top button,#shivti-study-drawer .sh-controls,#shivti-study-drawer .sh-bar,#shivti-study-drawer .sh-pop,#shivti-study-drawer .sh-edition-tools,#shivti-study-drawer .sh-foot,#shivti-study-drawer .sh-audio-bar,#shivti-study-drawer .sh-note{display:none!important}
 #shivti-study-drawer .sh-head{background:none!important;color:#111!important;padding:0 0 12px!important;max-height:none!important;border-bottom:1.5px solid #ccc!important}
 #shivti-study-drawer .sh-head:before{display:none!important}
 #shivti-study-drawer .sh-kicker,#shivti-study-drawer .sh-kicker span,#shivti-study-drawer .sh-byline,#shivti-study-drawer .sh-byline a{color:#444!important}
 #shivti-study-drawer .sh-body{overflow:visible!important;padding:12px 0!important;background:#fff!important;color:#111!important}
 #shivti-study-drawer .sh-edition{border:0!important;box-shadow:none!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important}
 #shivti-study-drawer[data-reading-mode="chazara"] .sh-chazara{box-shadow:none!important;border:0!important;padding:0!important;margin:0!important;max-width:none!important;page-break-inside:avoid}
 #shivti-study-drawer .sh-timed button[aria-current],#shivti-study-drawer .sh-timed p[data-sync-line="true"]{background:transparent!important;box-shadow:none!important;color:inherit!important;padding:0!important;margin-inline:0!important}
 #shivti-study-drawer .sh-inline-source-pill{background:#fff!important;border-color:#999!important;color:#111!important;font-size:10.5px!important}
}
.sh-chazara{width:calc(100% - 32px);max-width:68ch;margin:18px auto;background:var(--page);border:1px solid var(--line);border-radius:16px;padding:clamp(18px,4vw,28px);font-family:system-ui;color:var(--ink)}
.sh-chazara-kicker{font:800 11px system-ui;letter-spacing:.12em;color:var(--accent);text-transform:uppercase}
.sh-chazara h2{font:600 clamp(20px,4vw,26px)/1.2 Georgia,serif;margin:6px 0 14px;color:var(--ink)}
.sh-chazara-block{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
.sh-chazara-block h3{font:800 12px system-ui;letter-spacing:.06em;text-transform:uppercase;color:var(--accent);margin:0 0 6px}
.sh-chazara-block p{font:400 15px/1.55 Georgia,serif;margin:0}
.sh-chazara-block ul,.sh-chazara-block ol{margin:4px 0 0;padding-left:20px;font:400 15px/1.55 Georgia,serif}
.sh-chazara-block li{margin-bottom:4px}
.sh-chazara-pills{display:flex;flex-wrap:wrap;gap:6px}
.sh-chazara-pills span{font:600 12.5px system-ui;background:var(--soft);border:1px solid var(--line);color:var(--ink);padding:4px 9px;border-radius:8px}
.sh-outline-section{font:800 10.5px system-ui;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);padding:6px 11px 2px}
.sh-chapter-heading{margin:24px 0 10px;padding:10px 0 6px;border-top:1px solid var(--line)}
.sh-chapter-heading:first-child{margin-top:4px;border-top:0}
.sh-chapter-heading button{display:flex!important;align-items:center;gap:10px;width:100%;text-align:start;background:none;border:0;padding:4px 0;color:var(--ink);font:700 17px/1.3 Georgia,serif;cursor:pointer}
.sh-chapter-heading button small{font:800 11.5px system-ui;color:var(--accent);background:var(--tint);padding:2px 8px;border-radius:999px;font-variant-numeric:tabular-nums;flex:none}
.sh-chapter-heading button:hover span{text-decoration:underline;text-underline-offset:3px}
.sh-story-banner{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;margin:0 0 14px;border-radius:12px;background:#fef3c7;border:1px solid #f59e0b;color:#78350f;font:600 13px/1.35 system-ui}
.sh-story-banner-actions{display:flex;gap:8px;align-items:center}
.sh-story-banner button{border:1px solid #d97706;background:#fffbeb;color:#92400e;border-radius:8px;padding:4px 10px;font:700 12px system-ui;cursor:pointer}
.sh-story-banner button:hover{background:#fde68a}
#shivti-study-drawer .sh-timed p.sh-story-line,.sh-story-line{background:rgba(254,243,199,0.68)!important;border-inline-start:4px solid #d97706!important;padding:8px 12px!important;margin-inline:-12px!important;border-radius:0 8px 8px 0!important}
.sh-story-marker{display:flex;align-items:center;gap:8px;margin:12px -12px 6px;font:800 11px/1 system-ui;letter-spacing:.08em;color:#92400e}
.sh-story-marker span{background:#fde68a;border:1px solid #f59e0b;padding:4px 10px;border-radius:999px}
.sh-story-marker.sh-story-end{margin:6px -12px 16px}
`;
export function ShiurStudy({recordingId,title,rabbi,rabbiHref,storyRange,startOpen=false,onPlay}:Props){
  const {selectedId,open,refresh}=useShiurStudy();
  const launcher=useRef<HTMLButtonElement>(null);
  const launchedFromLink=useRef<string|null>(null);
  const available=hasFullTranscript(recordingId);
  useEffect(()=>{
    if(!available)return;
    const info={recordingId,title,rabbi,rabbiHref,storyRange,onPlay};
    const launchKey = `${recordingId}:${storyRange?.startSec ?? ''}:${storyRange?.endSec ?? ''}`;
    if(startOpen&&launchedFromLink.current!==launchKey){
      launchedFromLink.current=launchKey;
      open(info,launcher.current);
    } else refresh(info);
  },[available,startOpen,recordingId,title,rabbi,rabbiHref,storyRange?.startSec,storyRange?.endSec,onPlay,open,refresh]);
  if(!available)return startOpen?<p role="status" className="sh-unavailable">This shiur’s full transcript isn’t available yet.</p>:null;
  const expanded=selectedId===recordingId;
  const warm=()=>{ void prefetchTranscript(recordingId).catch(()=>{}); };
  return <button type="button" className="sh-launch" ref={launcher} aria-expanded={expanded} aria-controls={expanded?'shivti-study-drawer':undefined} onMouseEnter={warm} onFocus={warm} onPointerDown={warm} onClick={event=>{
    onPlay?.();
    open({recordingId,title,rabbi,rabbiHref,storyRange,onPlay},event.currentTarget);
  }}>
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg> Transcript
  </button>;
}

type ReaderTool='find'|'outline'|'type'|null;
type Paper='day'|'paper'|'night';
const glyphs={
  expand:'M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6',
  shrink:'M10 4v6H4M20 10h-6V4M14 20v-6h6M4 14h6v6',
  close:'M6 6l12 12M6 18L18 6',find:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  outline:'M3 6h1M3 12h1M3 18h1M8 6h13M8 12h13M8 18h13',
  mark:'M6 3h12v18l-6-4-6 4Z',up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7',
  wave:'M2 10v4m4-8v12m4-15v18m4-15v12m4-10v8m4-6v4',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  transcript:'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3',
  print:'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z'
};
function Glyph({name}:{name:keyof typeof glyphs}){
  return <svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={glyphs[name]}/></svg>;
}

// Split for presentation only. Concatenation always reproduces the input.
function readingBlocks(text:string){
  if(text.length<540)return [text];
  const blocks:string[]=[];
  let start=0;
  for(const match of text.matchAll(/[.!?׃]["'’”»)]*\s+/gu)){
    const end=match.index!+match[0].length;
    if(end-start>=280&&text.length-end>100){
      blocks.push(text.slice(start,end));start=end;
    }
  }
  blocks.push(text.slice(start));
  return blocks;
}
function getNumber(key:string, fallback=0){
  try{const raw=localStorage.getItem(key);return raw!==null&&Number.isFinite(+raw)?+raw:fallback}catch{return fallback}
}
function saveNumber(key:string,value:number){
  try{localStorage.setItem(key,String(value))}catch{/* Private browsing still supports this session. */}
}
type Match={range:Range;block:HTMLElement};
function findText(root:HTMLElement,query:string){
  const hits:Match[]=[];
  const needle=query.trim().toLowerCase();
  if(!needle)return hits;
  for(const block of root.querySelectorAll<HTMLElement>('article p,article h3,article li,article h2')){
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
    const nodes:{node:Node;start:number;end:number}[]=[];
    let text='';
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      const start=text.length;text+=n.textContent||'';
      nodes.push({node:n,start,end:text.length});
    }
    const lower=text.toLowerCase();
    for(let i=lower.indexOf(needle);i>=0;i=lower.indexOf(needle,i+needle.length)){
      const a=nodes.find(n=>n.end>i),b=nodes.find(n=>n.end>=i+needle.length);
      if(!a||!b)continue;
      const range=new Range();
      range.setStart(a.node,i-a.start);range.setEnd(b.node,i+needle.length-b.start);
      hits.push({range,block});
      if(hits.length===1500)return hits;
    }
  }
  return hits;
}
const papers:Paper[]=['day','paper','night'];
const pref='shivti:reader:2:';

function ShiurStudyDrawer({recordingId,title,rabbi,rabbiHref,storyRange:initialStoryRange,onPlay,onClose}:StudyInfo & {onClose:()=>void}){
  const initialCached=packetCache.has(recordingId)?packetCache.get(recordingId)??null:undefined;
  const [mode,setMode]=useState<Mode>('transcript');
  const [storyHighlight,setStoryHighlight]=useState<StoryRange|null>(initialStoryRange||null);
  useEffect(()=>{ setStoryHighlight(initialStoryRange||null); },[recordingId, initialStoryRange?.startSec, initialStoryRange?.endSec]);
  const [chazaraSheet,setChazaraSheet]=useState<ShiurChazara|null>(null);
  const [chaptersList,setChaptersList]=useState<ShiurChapter[]>([]);
  const [onlineSources,setOnlineSources]=useState<ShiurSourceRef[]>([]);
  const [activeSource,setActiveSource]=useState<ShiurSourceRef|null>(null);
  const [reportOpen,setReportOpen]=useState(false);
  const [reportWrong,setReportWrong]=useState('');
  const [reportFix,setReportFix]=useState('');
  const [reportNote,setReportNote]=useState('');
  const [reportState,setReportState]=useState<'idle'|'sending'|'done'|'error'>('idle');
  // Mesivta Mode: double-click word lookup + personal vocabulary list
  type VocabEntry = { word: string; term: string; meaning: string; literal?: string; lang?: string; count: number; lastSeen: number };
  const [vocabOpen,setVocabOpen]=useState(false);
  const [vocabList,setVocabList]=useState<VocabEntry[]>(()=>{
    try{const raw=localStorage.getItem('shivti:vocab:v1');const p=JSON.parse(raw||'[]');return Array.isArray(p)?p:[];}catch{return [];}
  });
  const [activeDef,setActiveDef]=useState<{word:string;loading:boolean;term?:string;meaning?:string;literal?:string;lang?:string;error?:string}|null>(null);
  function saveVocab(next:VocabEntry[]){
    setVocabList(next);
    try{localStorage.setItem('shivti:vocab:v1',JSON.stringify(next));}catch{}
  }
  const lookupWord=useCallback((rawWord:string,context:string)=>{
    const word=rawWord.trim().replace(/[\u0591-\u05c7]/g,'').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'');
    if(!word||word.length<2)return;
    setActiveDef({word,loading:true});
    fetch(`/api/define-term?word=${encodeURIComponent(word)}&context=${encodeURIComponent(context.slice(0,260))}`)
      .then(async r=>{if(!r.ok)throw Error('Could not look up word');return r.json();})
      .then(d=>{
        const entry={word,term:String(d.term||word),meaning:String(d.meaning||''),literal:String(d.literal||''),lang:String(d.lang||'')};
        setActiveDef({...entry,loading:false});
        setVocabList(prev=>{
          const key=word.toLowerCase();
          const existing=prev.find(x=>x.word.toLowerCase()===key);
          const next=existing
            ? prev.map(x=>x.word.toLowerCase()===key?{...x,...entry,count:x.count+1,lastSeen:Date.now()}:x)
            : [{...entry,count:1,lastSeen:Date.now()},...prev];
          next.sort((a,b)=>b.count-a.count||b.lastSeen-a.lastSeen);
          const trimmed=next.slice(0,120);
          try{localStorage.setItem('shivti:vocab:v1',JSON.stringify(trimmed));}catch{}
          return trimmed;
        });
      })
      .catch(()=>setActiveDef({word,loading:false,error:'Could not look up that word right now.'}));
  },[]);
  function handleBodyDoubleClick(e:React.MouseEvent<HTMLDivElement>){
    if(mode==='chazara')return;
    const sel=window.getSelection?.()?.toString().trim()||'';
    const target=e.target as HTMLElement|null;
    const raw=sel || (target?.closest('button[data-s]')?.textContent||'');
    const context=(target?.closest('p')?.textContent||'').slice(0,280);
    if(raw && raw.split(/\s+/).length<=3){
      lookupWord(raw,context);
    }
  }
  // Per-shiur timestamped Notes
  type ShiurNote = { id: string; text: string; timeSec?: number; createdAt: number };
  const notesStorageKey = `shivti:notes:${recordingId}`;
  const [notesOpen,setNotesOpen]=useState(false);
  const [notes,setNotes]=useState<ShiurNote[]>(()=>{
    try{const raw=localStorage.getItem(`shivti:notes:${recordingId}`);const p=JSON.parse(raw||'[]');return Array.isArray(p)?p:[];}catch{return [];}
  });
  const [noteDraft,setNoteDraft]=useState('');
  const [noteWithTs,setNoteWithTs]=useState(true);
  const [notesCopied,setNotesCopied]=useState(false);
  useEffect(()=>{
    try{const raw=localStorage.getItem(notesStorageKey);const p=JSON.parse(raw||'[]');setNotes(Array.isArray(p)?p:[]);}catch{setNotes([]);}
  },[notesStorageKey]);
  function persistNotes(next:ShiurNote[]){
    setNotes(next);
    try{localStorage.setItem(notesStorageKey,JSON.stringify(next));}catch{}
  }
  function addNote(){
    const text=noteDraft.trim();
    if(!text)return;
    const timeSec=noteWithTs&&isCurrentAudio&&status.currentTime>0?Math.floor(status.currentTime):undefined;
    persistNotes([{id:`n-${Date.now()}`,text,timeSec,createdAt:Date.now()},...notes]);
    setNoteDraft('');
  }
  async function submitMistakeReport(e:React.FormEvent){
    e.preventDefault();
    if(!reportWrong.trim()||reportState==='sending')return;
    setReportState('sending');
    try{
      const r=await fetch('/api/report-mistake',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({recordingId,title,mode:mode==='written'?'written':'transcript',lang,wrongText:reportWrong.trim(),suggestedFix:reportFix.trim(),note:reportNote.trim()})});
      if(!r.ok)throw Error('Failed');
      setReportState('done');
      setReportWrong('');setReportFix('');setReportNote('');
      setTimeout(()=>{setReportOpen(false);setReportState('idle');},1600);
    }catch{
      setReportState('error');
    }
  }
  useEffect(()=>{
    let active=true;
    void loadShiurInsights().then(bundle=>{
      if(!active)return;
      setChazaraSheet(bundle.chazara[recordingId]||null);
      setChaptersList(bundle.chapters[recordingId]||[]);
    });
    void loadShiurSourcesByRecording().then(byRec=>{
      if(!active)return;
      setOnlineSources(Array.isArray(byRec[recordingId])?byRec[recordingId]:[]);
    });
    return ()=>{active=false;};
  },[recordingId]);
  const [lang,setLang]=useState<'en'|'he'>(()=>{
    const options=initialCached?.status==='draft'?initialCached.writtenDraft:initialCached?.written;
    return options?.en?'en':options?.he?'he':'en';
  });
  const [packet,setPacket]=useState<Packet|null>(initialCached??null);
  const [progress,setProgress]=useState<Progress>(()=>initialCached===undefined?'idle':initialCached?'loaded':'missing');
  const [retry,setRetry]=useState(0);
  const closeButton=useRef<HTMLButtonElement>(null),body=useRef<HTMLDivElement>(null),drawer=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!/^[-A-Za-z0-9_:]{1,180}$/.test(recordingId)){setProgress('missing');return;}
    if(retry===0 && packetCache.has(recordingId)){
      const cached=packetCache.get(recordingId)??null;
      setPacket(cached);
      setProgress(cached?'loaded':'missing');
      const options=cached?.status==='draft'?cached.writtenDraft:cached?.written;
      setLang(options?.en?'en':options?.he?'he':'en');
      return;
    }
    let cancelled=false;
    setProgress('loading');setPacket(null);
    if(retry>0)packetCache.delete(recordingId);
    prefetchTranscript(recordingId)
      .then(v=>{if(!cancelled){setPacket(v);setProgress(v?'loaded':'missing');const options=v?.status==='draft'?v.writtenDraft:v?.written;setLang(options?.en?'en':options?.he?'he':'en');}})
      .catch(()=>{if(!cancelled)setProgress('error');});
    return ()=>{cancelled=true;};
  },[recordingId,retry]);
  const [wide,setWide]=useState(true);
  const [tool,setTool]=useState<ReaderTool>(null);
  const [size,setSize]=useState(()=>Math.min(28,Math.max(15,getNumber(pref+'size',19))));
  const [paper,setPaper]=useState<Paper>(()=>papers[getNumber(pref+'paper')]||'day');
  const [query,setQuery]=useState('');
  const [hits,setHits]=useState<Match[]>([]);
  const [index,setIndex]=useState(0);
  const [place,setPlace]=useState(0);
  const [saved,setSaved]=useState<number|null>(null);
  const [outline,setOutline]=useState<HTMLElement[]>([]);
  const search=useRef<HTMLInputElement>(null);
  const lastTool=useRef<HTMLButtonElement|null>(null);
  const editionKey=pref+recordingId+':'+(mode==='written'?lang:'spoken');
  const spoken=useMemo(()=>{
    if(!packet||packet.words)return [];
    return packet.turns
      ? packet.turns.map(turn=>({...turn,blocks:turn.text.split(/\n\s*\n/u).flatMap(readingBlocks)}))
      : [{speaker:null,blocks:packet.paragraphs.flatMap(readingBlocks)}];
  },[packet]);
  const [spokenShown,setSpokenShown]=useState(8);
  useEffect(()=>{
    if(spoken.length<=8){setSpokenShown(spoken.length);return;}
    setSpokenShown(8);
    const timer=setTimeout(()=>setSpokenShown(spoken.length),48);
    return ()=>clearTimeout(timer);
  },[spoken.length]);
  const jump=useCallback((ratio:number)=>{
    const el=body.current;
    if(el)el.scrollTop=Math.max(0,el.scrollHeight-el.clientHeight)*ratio;
  },[]);
  const readPosition=useCallback(()=>{
    const el=body.current;
    if(!el)return 0;
    const max=el.scrollHeight-el.clientHeight;
    if(max<=4)return 0;
    return Math.min(1,Math.max(0,el.scrollTop/max));
  },[]);
  useEffect(()=>{
    setTool(null);setQuery('');setHits([]);setIndex(0);setPlace(0);
    const el=body.current;
    if(!el||progress!=='loaded')return;
    const mark=getNumber(editionKey+':bookmark',-1);
    setSaved(mark<0?null:mark);
    const ratio=getNumber(editionKey);
    const clamped=ratio>=0.98?0:ratio;
    if(clamped>0)jump(clamped);
    else el.scrollTop=0;
    setPlace(readPosition());
    let pending=readPosition(),timer:ReturnType<typeof setTimeout>|undefined;
    function store(){saveNumber(editionKey,pending>=0.98?0:pending)}
    function scroll(){pending=readPosition();setPlace(pending);clearTimeout(timer);timer=setTimeout(store,250)}
    el.addEventListener('scroll',scroll);
    return ()=>{el.removeEventListener('scroll',scroll);clearTimeout(timer);store()};
  },[editionKey,progress,mode,jump,readPosition]);
  useEffect(()=>{
    const el=body.current;
    if(!el||progress!=='loaded'){setOutline([]);return;}
    const frame=requestAnimationFrame(()=>{
      if(!body.current)return;
      const positions=Array.from(body.current.querySelectorAll<HTMLElement>(mode==='written'?'article section':'article p'));
      setOutline(mode==='written'?positions:positions.filter((p,i)=>i%4===0||p.previousElementSibling?.classList.contains('sh-speaker')));
    });
    return ()=>cancelAnimationFrame(frame);
  },[editionKey,progress,mode]);
  useEffect(()=>{
    if(tool!=='find'||!body.current)return;
    search.current?.focus({preventScroll:true});
    const timer=setTimeout(()=>{
      if(!body.current)return;
      const results=findText(body.current,query);
      setIndex(0);setHits(results);
    },120);
    return ()=>clearTimeout(timer);
  },[tool,query,editionKey]);
  useEffect(()=>{
    const hit=hits[index],el=body.current;
    if(tool!=='find'||!hit||!el||!el.contains(hit.block))return;
    hit.block.dataset.match='true';
    if(typeof Highlight!=='undefined'&&CSS.highlights){
      CSS.highlights.set('shivti-hit',new Highlight(hit.range));
    }
    const frame=requestAnimationFrame(()=>{
      el.scrollTop+=hit.range.getBoundingClientRect().top-el.getBoundingClientRect().top-el.clientHeight*.36;
    });
    return ()=>{
      cancelAnimationFrame(frame);
      delete hit.block.dataset.match;
      if(typeof CSS!=='undefined')CSS.highlights?.delete('shivti-hit');
    };
  },[tool,hits,index]);
  function toggle(next:ReaderTool){
    setTool(tool===next?null:next);
    if(next!=='find'){setHits([]);setQuery('')}
  }
  function step(delta:number){if(hits.length)setIndex(i=>(i+delta+hits.length)%hits.length)}
  function reposition(change:()=>void){
    const el=body.current;
    if(!el)return;
    const top=el.getBoundingClientRect().top;
    const anchor=Array.from(el.querySelectorAll('article p')).find(p=>p.getBoundingClientRect().bottom>top);
    const offset=anchor?anchor.getBoundingClientRect().top-top:0;
    change();
    requestAnimationFrame(()=>{if(anchor?.isConnected)el.scrollTop+=anchor.getBoundingClientRect().top-el.getBoundingClientRect().top-offset});
  }
  function goTo(target:HTMLElement){
    setTool(null);
    requestAnimationFrame(()=>{
      const el=body.current;if(!el)return;
      el.scrollTop+=target.getBoundingClientRect().top-el.getBoundingClientRect().top-14;
      el.focus({preventScroll:true});
    });
  }

  useEffect(()=>{
    const frame=requestAnimationFrame(()=>closeButton.current?.focus({preventScroll:true}));
    return ()=>cancelAnimationFrame(frame);
  },[]);
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();if(tool){setTool(null);setHits([]);setQuery('');lastTool.current?.focus()}else onClose();}};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[onClose,tool]);
  const {activeRecording,isPlaying}=useListenerPlayback();
  const {status,player}=useListenerStatus();
  const {seekBy,pausePlayback,resumePlayback}=useListenerActions();
  const isCurrentAudio=activeRecording?.id===recordingId;
  const jumpAudioTo=useCallback((sec:number)=>{
    if(!Number.isFinite(sec)||sec<0)return;
    if(!isCurrentAudio)onPlay?.();
    void player.seekTo(sec);
    player.play();
  },[isCurrentAudio,onPlay,player]);
  const formatStudyTime=(s:number)=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
  const [followAudio,setFollowAudio]=useState(true);
  const [syncNonce,setSyncNonce]=useState(0);
  const [dockMounted,setDockMounted]=useState(false);
  const handleUserScroll=useCallback(()=>setFollowAudio(false),[]);
  useEffect(()=>{
    let dock:Element|null=null;
    let frame=0;
    const reserve=()=>{
      setDockMounted(Boolean(dock));
      if(drawer.current){
        drawer.current.style.bottom='0';
        drawer.current.style.paddingBottom=dock?Math.max(0,window.innerHeight-dock.getBoundingClientRect().top+10)+'px':'0px';
      }
    };
    const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(reserve);
    const locateDock=()=>{
      const next=document.querySelector('[data-testid="listening-dock"]');
      if(next===dock){reserve();return;}
      resize?.disconnect();
      dock=next;
      if(dock)resize?.observe(dock);
      reserve();
    };
    const scheduleLocate=()=>{
      if(frame)return;
      frame=requestAnimationFrame(()=>{frame=0;locateDock();});
    };
    scheduleLocate();
    const changes=new MutationObserver(scheduleLocate);
    changes.observe(document.body,{subtree:true,childList:true});
    window.addEventListener('resize',reserve);
    return ()=>{cancelAnimationFrame(frame);changes.disconnect();resize?.disconnect();window.removeEventListener('resize',reserve);};
  },[]);

  const draftEdition=packet?.status==='draft';
  const availableEditions=draftEdition?packet?.writtenDraft:packet?.written;
  const initialEdition=availableEditions?.[lang];
  const {token}=useAdminSession();
  const [onlineEdition,setOnlineEdition]=useState<{key:string;value:LiveEdition|null;failed?:boolean}>();
  const [adminMode,setAdminMode]=useState(false);
  const [editing,setEditing]=useState<{section:number;paragraph:number;baseRevision:string;text:string}|null>(null);
  const [editError,setEditError]=useState('');
  const [busy,setBusy]=useState(false);
  const [pdfLoading,setPdfLoading]=useState(false),[pdfError,setPdfError]=useState('');
  const updateKey=recordingId+':'+lang;
  const liveKey=useRef(updateKey);
  liveKey.current=updateKey;
  const activeOnline=onlineEdition?.key===updateKey?onlineEdition:undefined;
  const display=activeOnline?.value?.edition??initialEdition;
  const writtenInlineSources=useMemo(()=>{
    const map=new Map<string,ShiurSourceRef[]>();
    if(!display||!onlineSources.length)return map;
    const flatParas:string[]=[];
    const flatKeys:string[]=[];
    display.sections.forEach((sec,si)=>{
      sec.paragraphs.forEach((para,pi)=>{
        flatParas.push(para);
        flatKeys.push(`${si}:${pi}`);
      });
    });
    const matched=mapSourcesToParagraphs(onlineSources,flatParas);
    matched.forEach((srcs,idx)=>{
      const key=flatKeys[idx];
      if(key)map.set(key,srcs);
    });
    return map;
  },[display,onlineSources]);
  const writtenSourcePlacement=useMemo(()=>{
    const inlineRefs=new Set<string>();
    writtenInlineSources.forEach((srcs)=>srcs.forEach((s)=>inlineRefs.add(s.ref)));
    const before:ShiurSourceRef[]=[];
    const end:ShiurSourceRef[]=[];
    for(const src of onlineSources){
      if(inlineRefs.has(src.ref))continue;
      const isPrimaryText=/^(gemara|mishnah|tanach|torah|chumash|talmud)$/i.test(src.category||'');
      const nearStart=typeof src.startSec==='number'&&src.startSec>=0&&src.startSec<=240;
      if((isPrimaryText&&(nearStart||typeof src.startSec!=='number'))&&before.length<4){
        before.push(src);
      }else{
        end.push(src);
      }
    }
    return {
      before,
      inlineCount:inlineRefs.size,
      end,
    };
  },[onlineSources,writtenInlineSources]);
  const spokenInlineSources=useMemo(()=>{
    const map=new Map<string,ShiurSourceRef[]>();
    if(!spoken.length||!onlineSources.length||packet?.words)return map;
    const flatParas:string[]=[];
    const flatKeys:string[]=[];
    spoken.forEach((turn,ti)=>{
      turn.blocks.forEach((block,bi)=>{
        flatParas.push(block);
        flatKeys.push(`${ti}:${bi}`);
      });
    });
    const matched=mapSourcesToParagraphs(onlineSources,flatParas);
    matched.forEach((srcs,idx)=>{
      const key=flatKeys[idx];
      if(key)map.set(key,srcs);
    });
    return map;
  },[spoken,onlineSources,packet?.words]);
  const endpoint='/api/written-editions/'+encodeURIComponent(recordingId)+'/'+lang;
  const adminEndpoint='/api/admin/written-editions/'+encodeURIComponent(recordingId)+'/'+lang;
  useEffect(()=>{
    if(mode!=='written'||!initialEdition)return;
    const abort=new AbortController();
    fetch(apiUrl(endpoint),{signal:abort.signal,cache:'no-store'}).then(async(r)=>{
      if(r.status===404)return null;
      if(!r.ok)throw Error('Could not load latest Written Shiur');
      const parsed=parseLiveEdition(await r.json(),recordingId,lang);
      if(!parsed)throw Error('Could not load latest Written Shiur');
      return parsed;
    }).then(value=>{if(!abort.signal.aborted)setOnlineEdition({key:updateKey,value})})
      .catch(()=>{if(!abort.signal.aborted)setOnlineEdition({key:updateKey,value:null,failed:true})});
    return ()=>abort.abort();
  },[endpoint,initialEdition,lang,mode,recordingId,updateKey]);
  useEffect(()=>{setAdminMode(false);setEditing(null);setEditError('');setPdfError('')},[recordingId,lang,mode,token]);
  function printCurrentVersion(){
    if(typeof window==='undefined')return;
    setTool(null);
    document.body.classList.add('sh-printing');
    const cleanup=()=>{document.body.classList.remove('sh-printing');window.removeEventListener('afterprint',cleanup);};
    window.addEventListener('afterprint',cleanup);
    requestAnimationFrame(()=>{
      window.print();
      setTimeout(cleanup,1000);
    });
  }
  async function downloadCurrentPdf(){
    if(pdfLoading||!display)return;
    setPdfLoading(true);setPdfError('');
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),30000);
    try{
      const r=await fetch(apiUrl(endpoint+'/download'),{signal:abort.signal,cache:'no-store'});
      if(!r.ok||!(r.headers.get('content-type')||'').includes('application/pdf'))throw Error('Couldn’t make the PDF just now. Please try again.');
      const b=await r.blob();
      if(!b.size||b.size>3*1024*1024)throw Error('Couldn’t make the PDF just now. Please try again.');
      if(liveKey.current!==updateKey)return;
      const url=URL.createObjectURL(b),a=document.createElement('a');
      a.href=url;a.download=writtenPdfFilename(display.title || title,lang);
      document.body.appendChild(a);a.click();a.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){if(liveKey.current===updateKey)setPdfError(e instanceof Error&&e.name!=='AbortError'?e.message:'The PDF took too long. Please try again.')}
    finally{clearTimeout(timer);setPdfLoading(false)}
  }
  async function beginEdit(section:number,paragraph:number){
    if(!token||busy)return;
    setBusy(true);setEditError('');
    try{
      const r=await adminFetch(token,adminEndpoint,{cache:'no-store'});
      if(!r.ok)throw Error('Could not open the editor. Check your admin sign-in.');
      const v=parseLiveEdition(await r.json(),recordingId,lang);
      const text=v?.edition.sections[section]?.paragraphs[paragraph];
      if(!v||!text)throw Error('This paragraph is no longer available.');
      if (liveKey.current!==updateKey)return;
      setEditing({section,paragraph,baseRevision:v.revision,text});
      if(activeOnline?.value?.revision!==v.revision&&v.edition.sections[section]?.paragraphs[paragraph]!==display?.sections[section]?.paragraphs[paragraph]){
        const updated={...v};
        setOnlineEdition({key:updateKey,value:updated});
      }
    }catch(e){setEditError(e instanceof Error?e.message:'Could not open the editor.')}
    finally{setBusy(false)}
  }
  async function saveEdit(){
    if(!token||busy||!editing)return;
    setBusy(true);setEditError('');
    try{
      const r=await adminFetch(token,adminEndpoint,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(editing)});
      if(r.status===409)throw Error('Someone saved a newer version. Copy your edit, then cancel and reopen the paragraph.');
      if(!r.ok)throw Error('Edit not saved. Try again.');
      const v=parseLiveEdition(await r.json(),recordingId,lang);
      if(!v)throw Error('Saved version could not be displayed. Reopen this shiur to verify.');
      if(liveKey.current!==updateKey)return;
      setOnlineEdition({key:updateKey,value:v});
      setEditing(null);
    }catch(e){setEditError(e instanceof Error?e.message:'Edit not saved.')}
    finally{setBusy(false)}
  }
  const speakerLabel:Record<Speaker,string>={rabbi:'Rabbi',audience:'Audience question',unclear:'Speaker unclear'};
  return <aside id="shivti-study-drawer" ref={drawer} className="sh-drawer" data-reading-mode={mode} data-wide={wide} data-paper={paper} aria-label="Shivti full-screen study reader">
    <header className="sh-head">
      <div className="sh-top">
        <div className="sh-kicker"><Glyph name="wave"/> SHIVTI <span>STUDY</span></div>
        <button className="sh-close" ref={closeButton} aria-label="Close study view" onClick={onClose}><Glyph name="close"/></button>
      </div>
      <h2 className="sh-title" title={title} dir="auto">{title}</h2>
      {rabbi&&<p className="sh-byline" dir="auto">{rabbiHref?<Link testID="recording-metadata-link" href={rabbiHref as never} style={{ textDecorationLine: 'none' }}>{rabbi}</Link>:rabbi}</p>}
      <nav className="sh-controls" aria-label="Reading mode">
        <button className="sh-control" aria-pressed={mode==='transcript'} onClick={()=>setMode('transcript')}><Glyph name="transcript"/>Transcript</button>
        <button className="sh-control" aria-pressed={mode==='written'} onClick={()=>setMode('written')}><Glyph name="book"/>Written Shiur</button>
        {chazaraSheet&&<button className="sh-control" aria-pressed={mode==='chazara'} onClick={()=>setMode('chazara')}><Glyph name="mark"/>Chazara</button>}
      </nav>
    </header>
    {progress==='loaded'&&(mode==='transcript'||display)&&<>
      <nav className="sh-bar" aria-label="Reading tools">
        {(['find','outline','type'] as const).map(t=><button key={t} aria-expanded={tool===t} aria-label={t==='type'?'Text size and theme':t==='outline'?'Jump to passage':'Find in text'} onClick={e=>{lastTool.current=e.currentTarget;toggle(t)}}>
          {t==='type'?<b>Aa</b>:<Glyph name={t}/>}{t==='find'?'Find':t==='outline'?'Jump to':<span>Display</span>}
        </button>)}
        <button className="sh-save" aria-label={saved===null?'Bookmark this position':'Move bookmark here'} title={saved===null?'Bookmark this position':'Move bookmark here'} aria-pressed={saved!==null} onClick={()=>{
          const value=readPosition();saveNumber(editionKey+':bookmark',value);setSaved(value);
        }}><Glyph name="mark"/></button>
        {(mode==='transcript'||mode==='chazara')&&<button type="button" aria-label={mode==='chazara'?'Print 1-page Chazara':'Print raw transcript'} onClick={printCurrentVersion}>
          <Glyph name="print"/><span>{mode==='chazara'?'Print 1-Page':'Print'}</span>
        </button>}
        {(mode==='transcript'||mode==='written')&&<button type="button" aria-label="Report a mistake" onClick={()=>{setReportOpen(true);setReportState('idle');}}>
          <span>Report mistake</span>
        </button>}
        <button type="button" aria-expanded={notesOpen} aria-label="Class notes" onClick={()=>{setNotesOpen(v=>!v);setVocabOpen(false);}}>
          <span>Notes{notes.length?` (${notes.length})`:''}</span>
        </button>
        <button type="button" aria-expanded={vocabOpen} aria-label="Mesivta vocabulary list" onClick={()=>{setVocabOpen(v=>!v);setNotesOpen(false);}}>
          <span>Vocab{vocabList.length?` (${vocabList.length})`:''}</span>
        </button>
        {mode==='transcript'&&packet?.words&&<button type="button" className="sh-sync-pill" aria-pressed={followAudio} onClick={()=>{setFollowAudio(true);setSyncNonce(n=>n+1);if(!isCurrentAudio)onPlay?.();}}>
          <span className="sh-sync-dot" aria-hidden="true"/>{followAudio?'Following audio':'Sync to audio'}
        </button>}
      </nav>
      {tool==='find'&&<div className="sh-pop sh-find">
        <input aria-label="Search this text" type="search" dir="auto" ref={search} placeholder="Find a word or phrase" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1)}}}/>
        <small aria-live="polite">{query.trim()?(hits.length?(index+1)+' / '+hits.length+(hits.length===1500?'+':''):'No matches'):''}</small>
        <button disabled={!hits.length} aria-label="Previous match" onClick={()=>step(-1)}><Glyph name="up"/></button>
        <button disabled={!hits.length} aria-label="Next match" onClick={()=>step(1)}><Glyph name="down"/></button>
        <button aria-label="Close search" onClick={()=>toggle(null)}><Glyph name="close"/></button>
      </div>}
      {tool==='outline'&&<div className="sh-pop sh-outline">
        <button onClick={()=>{setTool(null);jump(0)}}><Glyph name="up"/>Beginning</button>
        {chaptersList.length>0&&<>
          <div className="sh-outline-section">Chapters</div>
          {chaptersList.map((ch,i)=><button key={'ch-'+i} onClick={()=>{setTool(null);if(!isCurrentAudio)onPlay?.();void player.seekTo(ch.startSec);player.play();}}><small>{formatChapterTime(ch.startSec)}</small><span dir="auto">{ch.label}</span></button>)}
          <div className="sh-outline-section">Sections</div>
        </>}
        {outline.map((p,i)=><button key={i} onClick={()=>goTo(p)}><small>{String(i+1).padStart(2,'0')}</small><span dir="auto">{(p.querySelector('h3')||p).textContent?.slice(0,140)}</span></button>)}
      </div>}
      {tool==='type'&&<div className="sh-pop sh-type">
        <button aria-label="Smaller text" disabled={size<=15} onClick={()=>reposition(()=>{setSize(size-1);saveNumber(pref+'size',size-1)})}>A−</button>
        <small>{size}px</small>
        <button aria-label="Larger text" disabled={size>=28} onClick={()=>reposition(()=>{setSize(size+1);saveNumber(pref+'size',size+1)})}>A+</button>
        {papers.map((p,i)=><button key={p} aria-pressed={paper===p} onClick={()=>{setPaper(p);saveNumber(pref+'paper',i)}}>{p}</button>)}
      </div>}
    </>}
        {notesOpen&&<div className="sh-pop" style={{maxHeight:'38%',padding:'12px max(14px,calc((100% - 840px)/2))',display:'flex',flexDirection:'column',gap:8}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
            <strong style={{fontSize:13.5}}>My notes for this shiur</strong>
            <div style={{display:'flex',gap:6}}>
              {notes.length>0&&<button type="button" onClick={()=>{
                const txt=notes.map(n=>`${n.timeSec!==undefined?`[${formatStudyTime(n.timeSec)}] `:''}${n.text}`).join('\n');
                void navigator.clipboard?.writeText(txt).then(()=>{setNotesCopied(true);setTimeout(()=>setNotesCopied(false),1500);});
              }}>{notesCopied?'Copied!':'Copy notes'}</button>}
              <button type="button" onClick={()=>setNotesOpen(false)} aria-label="Close notes"><Glyph name="close"/></button>
            </div>
          </div>
          <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
            <input value={noteDraft} onChange={e=>setNoteDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addNote();}}} placeholder="Write a note, kasha, or takeaway…" style={{flex:1,minWidth:180,padding:'8px 10px',borderRadius:9,border:'1px solid var(--line)',background:'var(--page)',color:'var(--ink)',fontSize:14}}/>
            {isCurrentAudio&&<label style={{fontSize:12,display:'inline-flex',alignItems:'center',gap:4,color:'var(--muted)'}}><input type="checkbox" checked={noteWithTs} onChange={e=>setNoteWithTs(e.target.checked)}/>{formatStudyTime(status.currentTime)}</label>}
            <button type="button" onClick={addNote} disabled={!noteDraft.trim()} style={{background:'var(--accent)',color:'#fff',borderRadius:9,padding:'0 14px',minHeight:36,fontWeight:700}}>Save</button>
          </div>
          {notes.length===0?<small style={{color:'var(--muted)'}}>No notes yet. Double-click any word in the transcript to look up its meaning (Mesivta Mode).</small>:<div style={{display:'flex',flexDirection:'column',gap:6}}>
            {notes.map(n=><div key={n.id} style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:8,padding:'7px 10px',borderRadius:9,background:'var(--page)',border:'1px solid var(--line)'}}>
              <div style={{fontSize:13.5,lineHeight:1.4,flex:1}}>
                {n.timeSec!==undefined&&<button type="button" onClick={()=>jumpAudioTo(n.timeSec!)} style={{minHeight:22,padding:'1px 7px',marginRight:6,borderRadius:999,background:'var(--tint)',color:'var(--accent)',fontSize:11.5,fontWeight:700}}>{formatStudyTime(n.timeSec)}</button>}
                <span dir="auto">{n.text}</span>
              </div>
              <button type="button" aria-label="Delete note" onClick={()=>persistNotes(notes.filter(x=>x.id!==n.id))} style={{minHeight:24,padding:'0 6px',fontSize:14}}>×</button>
            </div>)}
          </div>}
        </div>}
        {vocabOpen&&<div className="sh-pop" style={{maxHeight:'38%',padding:'12px max(14px,calc((100% - 840px)/2))',display:'flex',flexDirection:'column',gap:8}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}>
            <strong style={{fontSize:13.5}}>Mesivta Mode · My Vocabulary ({vocabList.length})</strong>
            <div style={{display:'flex',gap:6}}>
              {vocabList.length>0&&<button type="button" onClick={()=>saveVocab([])}>Clear all</button>}
              <button type="button" onClick={()=>setVocabOpen(false)} aria-label="Close vocabulary"><Glyph name="close"/></button>
            </div>
          </div>
          {vocabList.length===0?<small style={{color:'var(--muted)'}}>Double-click any Aramaic, Hebrew, or Yeshivish word in the transcript to see what it means and build your personal vocabulary list.</small>:<div style={{display:'flex',flexDirection:'column',gap:6}}>
            {vocabList.map(v=><div key={v.word} style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:8,padding:'7px 10px',borderRadius:9,background:'var(--page)',border:'1px solid var(--line)'}}>
              <div style={{fontSize:13,lineHeight:1.4,flex:1}}>
                <strong dir="auto">{v.term}</strong> <small style={{color:'var(--accent)',fontWeight:700}}>· {v.count}× looked up</small>
                <div style={{color:'var(--muted)',marginTop:2}}>{v.meaning}</div>
              </div>
              <button type="button" aria-label={`Remove ${v.word}`} onClick={()=>saveVocab(vocabList.filter(x=>x.word!==v.word))} style={{minHeight:24,padding:'0 6px',fontSize:14}}>×</button>
            </div>)}
          </div>}
        </div>}
        <div className="sh-body" tabIndex={0} aria-label="Reading area" style={{fontSize:size}} data-written-ready={mode==='written'&&!!display} ref={body} onDoubleClick={handleBodyDoubleClick}>
          {(progress==='idle'||progress==='loading')&&<p role="status">Loading study text…</p>}
          {progress==='error'&&<div role="status"><p>Study text couldn’t load.</p><button type="button" className="sh-control" onClick={()=>setRetry(n=>n+1)}>Try again</button></div>}
          {mode==='transcript'&&progress==='missing'&&<p role="status">This shiur’s transcript isn’t ready yet.</p>}
          {mode==='transcript'&&packet&&<>
            {packet.status==='excerpt'&&<p className="sh-note"><strong>Short transcript preview.</strong> This is only an excerpt, not the full shiur.</p>}
            {packet.status==='draft'&&<p className="sh-note sh-draft-note"><strong>Unreviewed transcript draft</strong> This draft may contain mistakes. Check the recording for exact wording and source quotations.</p>}
            {storyHighlight&&<div className="sh-story-banner" role="region" aria-label="Highlighted story">
              <span>Highlighting story · {formatChapterTime(storyHighlight.startSec)} – {formatChapterTime(storyHighlight.endSec)} ({Math.max(1,Math.round((storyHighlight.endSec-storyHighlight.startSec)/60))} min)</span>
              <span className="sh-story-banner-actions">
                <button type="button" onClick={()=>jumpAudioTo(storyHighlight.startSec)}>▶ Play story</button>
                <button type="button" onClick={()=>setStoryHighlight(null)}>Clear highlight</button>
              </span>
            </div>}
            <article aria-label="Spoken transcript">{packet?.words ? <TimedTranscript cues={packet.words} recordingId={recordingId} onPlay={onPlay} followAudio={followAudio} onUserScroll={handleUserScroll} syncNonce={syncNonce} chapters={chaptersList} sources={onlineSources} onOpenSource={setActiveSource} storyRange={storyHighlight}/> : spoken.slice(0,spokenShown).map((turn,i)=><div key={i} className={turn.speaker==='audience'?'sh-question':undefined}>
              {turn.speaker&&spoken[i-1]?.speaker!==turn.speaker&&<span className="sh-speaker" data-audience={turn.speaker==='audience'}>{speakerLabel[turn.speaker]}</span>}
              {turn.blocks.map((p,j)=><Fragment key={j}><TranscriptParagraph text={p}/>{spokenInlineSources.get(`${i}:${j}`)&&<InlineSourceBar sources={spokenInlineSources.get(`${i}:${j}`)!} onOpen={setActiveSource}/>}</Fragment>)}
            </div>)}</article>
          </>}
          {mode==='chazara'&&chazaraSheet&&<article className="sh-chazara" aria-label="1-Page Chazara review sheet">
            <div className="sh-chazara-kicker">1-Page Chazara Review Sheet</div>
            <h2>{chazaraSheet.title||title}</h2>
            <div className="sh-chazara-block">
              <h3>Core Kasha</h3>
              <p>{chazaraSheet.kasha}</p>
            </div>
            {chazaraSheet.marehMekomos.length>0&&<div className="sh-chazara-block">
              <h3>Key Mareh Mekomos</h3>
              <div className="sh-chazara-pills">{chazaraSheet.marehMekomos.map((m,i)=>{
                const mLow=m.toLowerCase();
                const matched=onlineSources.find(src=>src.label.toLowerCase()===mLow||src.ref.toLowerCase()===mLow||mLow.includes(src.ref.toLowerCase().split(',')[0])&&src.ref.length>=6||src.label.toLowerCase().includes(mLow));
                return matched
                  ? <button key={i} type="button" onClick={()=>setActiveSource(matched)} title="Open source with word-by-word interlinear translation">{m} · Interlinear</button>
                  : <span key={i}>{m}</span>;
              })}</div>
            </div>}
            <div className="sh-chazara-block">
              <h3>Mehalech</h3>
              <ol>{chazaraSheet.mehalech.map((step,i)=><li key={i}>{step}</li>)}</ol>
            </div>
            {chazaraSheet.nafkaMina&&<div className="sh-chazara-block">
              <h3>Nafka Mina / Takeaway</h3>
              <p>{chazaraSheet.nafkaMina}</p>
            </div>}
          </article>}
          {mode==='written'&&(progress==='loaded'||progress==='missing')&&<>
            {!display&&<div role="status"><p>The Written Shiur isn’t ready yet.</p><button className="sh-control" onClick={()=>setMode('transcript')}>Return to transcript</button></div>}
            {!!display&&<>
              <div className="sh-edition-tools">
                {draftEdition&&<p className="sh-written-draft" role="note" dir={lang==='he'?'rtl':'ltr'} lang={lang}>{lang==='he'
                  ? 'עיבוד כתוב שטרם נבדק. זהו עיבוד של השיעור, לא ציטוט מילה במילה מפי הרב.'
                  : 'Written adaptation · Not reviewed. This is not a word-for-word transcript of the Rabbi’s shiur.'}</p>}
                <div className="sh-edition-languages" role="group" aria-label="Written Shiur language">
                  {(['en','he'] as const).filter(l=>availableEditions?.[l]).map(l=><button key={l} type="button" className="sh-control" lang={l} aria-pressed={lang===l} onClick={()=>setLang(l)}>{l==='en'?'English':'עברית'}</button>)}
                </div>
                {!activeOnline&&<small role="status">Checking for updates…</small>}
                {activeOnline?.failed&&<small role="status">The latest saved edition couldn’t be checked. Reopen the reader to retry.</small>}
                <details className="sh-export-menu">
                  <summary className="sh-download">
                    <Glyph name="print"/>
                    <span>{lang==='he'?'הדפסה / PDF ▾':'Print / Download PDF ▾'}</span>
                  </summary>
                  <div className="sh-export-list" role="menu">
                    <button type="button" role="menuitem" aria-label="Print Written Shiur" onClick={(e)=>{e.currentTarget.closest('details')?.removeAttribute('open');printCurrentVersion();}}>
                      <Glyph name="print"/><span>{lang==='he'?'הדפסה ישירה':'Print this page'}</span>
                    </button>
                    {activeOnline&&!activeOnline.failed&&activeOnline.value&&(
                      activeOnline.value.directPdf?<button role="menuitem" type="button" disabled={pdfLoading} onClick={(e)=>{e.currentTarget.closest('details')?.removeAttribute('open');void downloadCurrentPdf();}}>{pdfLoading?(lang==='he'?'מכין PDF…':'Preparing PDF…'):(lang==='he'?'הורדת קובץ PDF':'Download formatted PDF')}</button>:
                        <a role="menuitem" href={apiUrl(endpoint+'/print')} target="_blank" rel="noopener noreferrer" onClick={(e)=>e.currentTarget.closest('details')?.removeAttribute('open')}>{lang==='he'?'פתיחה להדפסה / PDF':'Open print view / PDF'}</a>
                    )}
                    {activeOnline&&!activeOnline.failed&&!activeOnline.value&&display.pdf&&<a role="menuitem" lang={lang} download={writtenPdfFilename(display.title || title, lang)} href={display.pdf} onClick={(e)=>e.currentTarget.closest('details')?.removeAttribute('open')}>
                      {lang==='he'?(draftEdition?'הורדת טיוטת PDF':'הורדת קובץ PDF'):(draftEdition?'Download draft PDF':'Download formatted PDF')}
                    </a>}
                    {activeOnline&&!activeOnline.failed&&!activeOnline.value&&!display.pdf&&<button role="menuitem" type="button" disabled={pdfLoading} onClick={(e)=>{e.currentTarget.closest('details')?.removeAttribute('open');void downloadCurrentPdf();}}>{pdfLoading?(lang==='he'?'מכין PDF…':'Preparing PDF…'):(lang==='he'?'הורדת קובץ PDF':'Download formatted PDF')}</button>}
                  </div>
                </details>
                {token&&<button className="sh-control" type="button" disabled={busy} aria-pressed={adminMode} onClick={()=>{setAdminMode(!adminMode);setEditing(null);setEditError('')}}>{adminMode?'Exit editing':'Edit Written Shiur'}</button>}
                {editError&&<p role="alert">{editError}</p>}
                {pdfError&&<p role="alert">{pdfError}</p>}
              </div>
              <article className="sh-edition" aria-labelledby="shivti-written-title" dir={lang==='he'?'rtl':'ltr'} lang={lang}>
                <header className="sh-edition-header">
                  <div className="sh-edition-kicker">{lang==='he'?'שיעור כתוב':'WRITTEN SHIUR'}</div>
                  <h2 id="shivti-written-title" dir="auto">{display.title}</h2>
                  <p className="sh-edition-credit">{lang==='he'?'עיבוד מתוך השיעור המוקלט, לא תמלול מילה במילה':'Adapted from the recorded shiur, not a word-for-word transcript.'}</p>
                  {onlineSources.length>0&&<button type="button" className="sh-edition-sources-jump" onClick={()=>body.current?.querySelector('#shivti-sources-title')?.scrollIntoView({behavior:'smooth',block:'start'})}>
                    {lang==='he'
                      ? `${writtenSourcePlacement.before.length} לפני · ${writtenSourcePlacement.inlineCount} בגוף · ${writtenSourcePlacement.end.length} בסוף ↓`
                      : `${onlineSources.length} Sources (${writtenSourcePlacement.before.length} Before · ${writtenSourcePlacement.inlineCount} Inline · ${writtenSourcePlacement.end.length} End) ↓`}
                  </button>}
                </header>
                {writtenSourcePlacement.before.length>0&&<div className="sh-source-inline-card" aria-label={lang==='he'?'מקורות יסוד לפני הקריאה':'Core texts to read before this shiur'}>
                  <h4>{lang==='he'?'לפני שקוראים · מקורות היסוד לשיעור (לחץ לתרגום מילה במילה)':'Before You Read · Core Sources Needed for the Shiur (Tap for interlinear)'}</h4>
                  <div className="sh-source-pill-list">
                    {writtenSourcePlacement.before.map((src,idx)=><button key={`${src.ref}-${idx}`} type="button" className="sh-source-pill-btn" onClick={()=>setActiveSource(src)}>
                      <bdi>{src.label}</bdi>
                      <small>{lang==='he'?'תרגום':'Interlinear'}</small>
                    </button>)}
                  </div>
                </div>}
                {display.sections.map((s,i)=><section className="sh-edition-chapter" key={i}>{s.heading&&<h3 dir="auto">{s.heading}</h3>}{s.paragraphs.map((p,j)=>editing?.section===i&&editing.paragraph===j&&token?<div className="sh-admin-edit" key={j}>
                  <textarea aria-label="Edit this paragraph" dir={lang==='he'?'rtl':'ltr'} value={editing.text} maxLength={12000} disabled={busy} onChange={e=>setEditing({...editing,text:e.target.value})}/>
                  <div><button className="sh-control" type="button" disabled={busy||!editing.text.trim()} onClick={()=>void saveEdit()}>{busy?'Saving…':'Save public text'}</button>
                    <button className="sh-control" type="button" disabled={busy} onClick={()=>{setEditing(null);setEditError('')}}>Cancel</button></div>
                </div>:<Fragment key={j}><p>{display.seferStyle?writtenEmphasis(p):p}</p>{writtenInlineSources.get(`${i}:${j}`)&&<InlineSourceBar sources={writtenInlineSources.get(`${i}:${j}`)!} lang={lang} onOpen={setActiveSource}/>}{adminMode&&token&&!editing&&<button className="sh-control" type="button" disabled={busy} onClick={()=>void beginEdit(i,j)}>Edit paragraph {i+1}.{j+1}</button>}</Fragment>)}</section>)}
                {(writtenSourcePlacement.end.length>0||display.sources.length>0)&&<section className="sh-edition-sources" aria-labelledby="shivti-sources-title">
                  <h3 id="shivti-sources-title">{lang==='he'?'מראי מקומות נוספים להרחבה (ספריא + תרגום מילה במילה)':'Additional References & Further Study (Sefaria + Interlinear)'}</h3>
                  {writtenSourcePlacement.end.length>0&&<ul className="sh-edition-source-list">{writtenSourcePlacement.end.map((src,i)=><li key={`${src.ref}-${i}`}>
                    <button type="button" className="sh-source-row-btn" onClick={()=>setActiveSource(src)}>
                      <span style={{flex:'1 1 200px'}}>
                        <bdi style={{display:'block'}}>{src.label}</bdi>
                        <span className="sh-source-row-sub">
                          <bdi>{src.ref}</bdi>
                          {src.heRef?<> · <bdi dir="rtl">{src.heRef}</bdi></>:null}
                          {src.category?` · ${src.category}`:''}
                        </span>
                      </span>
                      <span className="sh-source-row-meta">
                        {typeof src.startSec==='number'&&src.startSec>0&&<span className="sh-source-chip">{formatChapterTime(src.startSec)}</span>}
                        <span className="sh-source-chip">{lang==='he'?'מקור + מילה במילה ↗':'Read Interlinear'}</span>
                      </span>
                    </button>
                  </li>)}</ul>}
                  {!!display.sources.length&&<ul className="sh-edition-source-list" style={writtenSourcePlacement.end.length?{marginTop:8,borderTop:'1px solid var(--line)',paddingTop:4}:undefined}>{display.sources.map((s,i)=><li key={`ed-${i}`}>{s.href?<a href={s.href} target="_blank" rel="noopener noreferrer"><bdi>{s.label}</bdi>{' '}<bdi className="sh-source-site" lang="en">HebrewBooks ↗</bdi><span className="sh-visually-hidden"> {lang==='he'?'נפתח בכרטיסייה חדשה':'opens in a new tab'}</span></a>:<span><bdi>{s.label}</bdi></span>}</li>)}</ul>}
                </section>}
              </article>
            </>}
          </>}
        </div>
    {progress==='loaded'&&(mode==='transcript'||display)&&<footer className="sh-foot">
      <input type="range" min={0} max={1000} value={Math.round(place*1000)} aria-label="Reading position" aria-valuetext={Math.round(place*100)+' percent'} onChange={e=>jump(Number(e.target.value)/1000)}/>
      <div><small>{Math.round(place*100)}% read</small>
        {saved!==null&&<><button onClick={()=>jump(saved)}><Glyph name="mark"/>Saved · {Math.round(saved*100)}%</button>
          <button aria-label="Remove bookmark" onClick={()=>{setSaved(null);saveNumber(editionKey+':bookmark',-1)}}><Glyph name="close"/></button></>}
        <button aria-label="Back to top" title="Back to top" onClick={()=>jump(0)}><Glyph name="up"/></button>
      </div>
    </footer>}
    {isCurrentAudio&&!dockMounted&&<div className="sh-audio-bar">
      <button type="button" className="sh-audio-play" onClick={()=>(isPlaying?pausePlayback():resumePlayback())}>{isPlaying?'⏸ Pause':'▶ Play'}</button>
      <button type="button" onClick={()=>seekBy(-15)}>↶ 15s</button>
      <button type="button" onClick={()=>seekBy(30)}>↷ 30s</button>
      <small>{formatStudyTime(status.currentTime)} / {formatStudyTime(status.duration)}</small>
    </div>}
    {activeSource&&<SourceReaderModal source={activeSource} theme={paper} lang={mode==='written'?lang:'en'} onJumpToTime={jumpAudioTo} onClose={()=>setActiveSource(null)}/>}
    {activeDef&&<div role="dialog" aria-label="Word definition" style={{position:'fixed',bottom:20,left:'50%',transform:'translateX(-50%)',zIndex:1180,width:'min(440px,calc(100% - 28px))',background:'var(--page,#fff)',color:'var(--ink,#172c44)',border:'1px solid var(--accent,#087f83)',borderRadius:16,padding:'14px 16px',fontFamily:'system-ui',boxShadow:'0 16px 40px rgba(9,24,38,.28)'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:10}}>
        <div>
          <span style={{fontSize:10.5,fontWeight:800,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--accent,#087f83)'}}>Mesivta Mode{activeDef.lang?` · ${activeDef.lang}`:''}</span>
          <div style={{fontSize:18,fontWeight:700,marginTop:2}} dir="auto">{activeDef.term||activeDef.word}</div>
        </div>
        <button type="button" aria-label="Close definition" onClick={()=>setActiveDef(null)} style={{background:'transparent',border:0,fontSize:20,color:'var(--muted,#52667a)',cursor:'pointer',padding:'0 4px'}}>×</button>
      </div>
      {activeDef.loading?<p style={{margin:'8px 0 0',fontSize:13.5,color:'var(--muted,#52667a)'}}>Looking up meaning…</p>:activeDef.error?<p style={{margin:'8px 0 0',fontSize:13.5,color:'#991b1b'}}>{activeDef.error}</p>:<>
        <p style={{margin:'8px 0 0',fontSize:14,lineHeight:1.45}}>{activeDef.meaning}</p>
        {activeDef.literal?<p style={{margin:'5px 0 0',fontSize:12.5,color:'var(--muted,#52667a)'}}>Literal: <em>{activeDef.literal}</em></p>:null}
        <div style={{marginTop:8,display:'flex',justifyContent:'space-between',alignItems:'center',fontSize:11.5,color:'var(--accent,#087f83)',fontWeight:650}}>
          <span>Saved to My Vocab</span>
          <button type="button" onClick={()=>{setActiveDef(null);setVocabOpen(true);setNotesOpen(false);}} style={{background:'var(--tint,#edf5f4)',color:'var(--accent,#087f83)',border:0,borderRadius:999,padding:'4px 10px',fontSize:11.5,fontWeight:700,cursor:'pointer'}}>View Vocab ({vocabList.length})</button>
        </div>
      </>}
    </div>}
    {reportOpen&&<div role="dialog" aria-modal="true" aria-label="Report a mistake" style={{position:'fixed',inset:0,zIndex:1200,display:'flex',alignItems:'center',justifyContent:'center',padding:16,background:'rgba(9,24,38,.55)'}} onClick={e=>{if(e.target===e.currentTarget)setReportOpen(false);}}>
      <form onSubmit={e=>void submitMistakeReport(e)} style={{width:'min(480px,100%)',background:'var(--page,#fff)',color:'var(--ink,#172c44)',border:'1px solid var(--line,#dce4eb)',borderRadius:16,padding:20,fontFamily:'system-ui',display:'flex',flexDirection:'column',gap:10,boxShadow:'0 18px 50px rgba(0,0,0,.28)'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
          <strong style={{fontSize:16}}>Report a mistake ({mode==='written'?'Written Shiur':'Transcript'})</strong>
          <button type="button" aria-label="Close" onClick={()=>setReportOpen(false)} style={{background:'transparent',border:0,fontSize:20,color:'var(--muted,#52667a)',cursor:'pointer'}}>×</button>
        </div>
        <label style={{fontSize:13,fontWeight:600}}>Wrong word or phrase *
          <input required value={reportWrong} onChange={e=>setReportWrong(e.target.value)} placeholder="e.g. בחלון or wrong source name" style={{display:'block',width:'100%',marginTop:4,padding:'9px 11px',borderRadius:9,border:'1px solid var(--line,#dce4eb)',background:'var(--soft,#f1f6f7)',color:'var(--ink,#172c44)',fontSize:14}}/>
        </label>
        <label style={{fontSize:13,fontWeight:600}}>Suggested correction
          <input value={reportFix} onChange={e=>setReportFix(e.target.value)} placeholder="e.g. בחלום" style={{display:'block',width:'100%',marginTop:4,padding:'9px 11px',borderRadius:9,border:'1px solid var(--line,#dce4eb)',background:'var(--soft,#f1f6f7)',color:'var(--ink,#172c44)',fontSize:14}}/>
        </label>
        <label style={{fontSize:13,fontWeight:600}}>Note (optional)
          <textarea value={reportNote} onChange={e=>setReportNote(e.target.value)} rows={2} placeholder="Timestamp or context" style={{display:'block',width:'100%',marginTop:4,padding:'9px 11px',borderRadius:9,border:'1px solid var(--line,#dce4eb)',background:'var(--soft,#f1f6f7)',color:'var(--ink,#172c44)',fontSize:14,resize:'vertical'}}/>
        </label>
        {reportState==='done'&&<div style={{color:'#166534',background:'#dcfce7',padding:'8px 10px',borderRadius:8,fontSize:13,fontWeight:600}}>Thank you — your correction was submitted for review!</div>}
        {reportState==='error'&&<div style={{color:'#991b1b',background:'#fee2e2',padding:'8px 10px',borderRadius:8,fontSize:13}}>Could not submit right now. Please try again.</div>}
        <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:4}}>
          <button type="button" onClick={()=>setReportOpen(false)} style={{padding:'8px 14px',borderRadius:9,border:'1px solid var(--line,#dce4eb)',background:'transparent',color:'var(--ink,#172c44)',fontWeight:600,cursor:'pointer'}}>Cancel</button>
          <button type="submit" disabled={reportState==='sending'||!reportWrong.trim()} style={{padding:'8px 16px',borderRadius:9,border:0,background:'#087f83',color:'#fff',fontWeight:700,cursor:'pointer'}}>{reportState==='sending'?'Sending…':'Submit correction'}</button>
        </div>
      </form>
    </div>}
  </aside>;
}
