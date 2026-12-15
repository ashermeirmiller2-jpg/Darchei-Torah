import { useRef, useState } from 'react';
import { Link } from 'expo-router';
import { apiUrl } from '@/lib/public-recordings';
import { fetchPublicJson } from '@/lib/public-api-cache';

type Speaker = {id:string; name:string; photoUrl?:string|null};
const parts = (name:string) => name.trim().replace(/^(?:ha)?(?:rav|rabbi|reb|r\.?)\s+/i,'').split(/\s+/);
const surname = (s:Speaker) => parts(s.name).slice(-1)[0];

function Portrait({speaker:s}:{speaker:Speaker}) {
  const [broken,setBroken] = useState('');
  const prepare = () => { void fetchPublicJson('/api/recordings/folder/'+encodeURIComponent(s.id)).catch(()=>{}); };
  const initials = parts(s.name).filter((_,i,a)=>!i || i===a.length-1).map(w=>w[0]).join('').toUpperCase();
  return <Link asChild href={('/rabbis/'+encodeURIComponent(s.id)) as never}>
    <a className="rg-card" onFocus={prepare} onMouseEnter={prepare} onTouchStart={prepare}>
      <span className="rg-art">
        {s.photoUrl && broken!==s.photoUrl ? <img src={apiUrl(s.photoUrl)} alt="" loading="lazy" onError={()=>setBroken(s.photoUrl || '')}/> : <span aria-hidden>{initials}</span>}
      </span>
      <strong dir="auto">{s.name}</strong>
      <span className="rg-action">Shiurim <span aria-hidden>→</span></span>
    </a>
  </Link>;
}

export function RabbiGallery({items,shelf=false,query='',change}:{items:Speaker[];shelf?:boolean;query?:string;change?:(q:string)=>void}) {
  const rail = useRef<HTMLDivElement>(null);
  const [az,setAz] = useState(false);
  const move = (dir:number) => {
    const el=rail.current;
    if(el) el.scrollBy({left:dir*el.clientWidth*.85,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  };
  const list=az?[...items].sort((a,b)=>surname(a).localeCompare(surname(b))||a.name.localeCompare(b.name)):items;
  return <section className={'rg '+(shelf?'rg-home':'rg-full')} aria-label="Rabbis">
    <style>{css}</style>
    <div className="rg-top">
      <div>{!shelf && <small>SHIVTI TORAH</small>}{shelf?<h2>Rabbis</h2>:<h1>Rabbis</h1>}</div>
      {shelf ? <div className="rg-nav">
        <button aria-label="Previous rabbis" onClick={()=>move(-1)}>←</button>
        <button aria-label="Next rabbis" onClick={()=>move(1)}>→</button>
        <Link href={'/rabbis' as never} asChild><a>View all →</a></Link>
      </div> : <div className="rg-tools">
        <label><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="7"/><path d="M15 15L22 22"/></svg>
          <input type="search" aria-label="Find a Rabbi" placeholder="Find a Rabbi…" value={query} onChange={e=>change?.(e.target.value)}/>
        </label>
        <select aria-label="Sort rabbis" value={az?'az':'default'} onChange={e=>setAz(e.target.value==='az')}>
          <option value="default">Shivti order</option><option value="az">Last name A–Z</option>
        </select>
      </div>}
    </div>
    {!shelf && <div role="status" className="rg-count">{items.length} {items.length===1?'Rabbi':'Rabbis'}{query.trim()?' found':''}</div>}
    <div ref={rail} className="rg-grid">{list.map(s=><Portrait key={s.id} speaker={s}/>)}</div>
  </section>;
}

const css=`
.rg{font-family:system-ui,sans-serif;color:#112f46;min-width:0;width:100%}
.rg-top,.rg-tools,.rg-nav,.rg label{display:flex;align-items:center;gap:10px}
.rg-top{justify-content:space-between;flex-wrap:wrap;gap:16px}
.rg-full .rg-top{padding:clamp(20px,4vw,42px);border-radius:24px;color:white;background:repeating-radial-gradient(circle at 84% 160%,transparent 0 15px,#ffffff0b 16px 17px),linear-gradient(110deg,#122e48,#186260)}
.rg small{font-weight:700;letter-spacing:3px;font-size:11px;color:#efcf93}
.rg h1,.rg h2{margin:0;font: bold clamp(38px,5vw,56px)/1.1 Georgia,serif}
.rg h2{font-size:31px}
.rg label,.rg select,.rg button,.rg-nav a{background:white;color:#124f50;border:1px solid #d7e5e4;border-radius:40px;padding:0 16px;height:44px;box-sizing:border-box;font:600 14px system-ui;cursor:pointer}
.rg input{font:16px system-ui;border:0;background:none;min-width:0;width:100%;color:#14304a;outline:none}
.rg label{flex:1;min-width:0;cursor:text}
.rg label:focus-within,.rg a:focus-visible,.rg button:focus-visible,.rg select:focus-visible{outline:3px solid #daae5d;outline-offset:2px}
.rg-tools{width:min(100%,510px);flex-wrap:wrap}
.rg-count{margin:22px 3px 0;font-size:14px;color:#486568;font-weight:600}
.rg button{width:40px;height:40px;font-size:20px;padding:0}
.rg-nav a{display:flex;align-items:center;text-decoration:none;background:#124f50;color:white}
.rg button:hover,.rg-nav a:hover{background:#196967;color:white}
.rg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(195px,100%),1fr));gap:18px;padding:16px 4px 28px}
.rg-home .rg-grid{display:flex;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:thin;scrollbar-color:#a2bfbb transparent}
.rg-home .rg-card{flex:0 0 clamp(158px,17vw,205px);scroll-snap-align:start}
.rg-card{box-sizing:border-box;display:flex;align-items:center;flex-direction:column;text-align:center;padding:0 0 18px;background:white;border:1px solid #dfe8e7;border-radius:21px;color:inherit;text-decoration:none;box-shadow:0 6px 15px #18384609;overflow:hidden}
.rg-art{width:100%;padding:20px 0 14px;display:grid;place-items:center;background:linear-gradient(165deg,#d9eeeb 0%,#f0f7f6 66%,white 66.5%)}
.rg-card:nth-child(3n+2) .rg-art{background:linear-gradient(165deg,#dce7f5,#f1f6fb 66%,white 66.5%)}
.rg-card:nth-child(3n) .rg-art{background:linear-gradient(165deg,#f2e6ce,#faf7f0 66%,white 66.5%)}
.rg-art>*{width:70%;aspect-ratio:1;object-fit:cover;object-position:center top;border-radius:50%;border:4px solid white;box-shadow:0 4px 16px #12334322;background:#163c50;color:#f4dbab;font:36px Georgia;display:grid;place-items:center}
.rg-card strong{font:bold 20px/1.2 Georgia,serif;padding:0 10px 12px;overflow-wrap:anywhere}
.rg-action{margin-top:auto;font-size:13px;font-weight:650;color:#14635d}
.rg-action span{margin-left:4px;font-size:17px}
.rg-card:hover{border-color:#6aa6a0;box-shadow:0 7px 18px #14304a18}
@media(max-width:600px){.rg-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.rg-card strong{font-size:17px}.rg-tools label{flex-basis:100%}.rg select{height:38px}.rg-nav{gap:5px}.rg button{width:34px;height:34px}.rg-nav a{padding:0 10px;height:38px}.rg h2{font-size:26px}}
`;
