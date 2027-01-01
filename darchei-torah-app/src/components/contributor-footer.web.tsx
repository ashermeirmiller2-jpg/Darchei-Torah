import { useCallback, useState } from 'react';
import { Link, useFocusEffect } from 'expo-router';
import { fetchPublicJson } from '@/lib/public-api-cache';
import { getInstantContributors } from '@/lib/instant-catalog';

export function ContributorFooter(){
  const [names,setNames]=useState<string[]>(()=>getInstantContributors());
  useFocusEffect(useCallback(()=>{
    let active=true;
    void fetchPublicJson<{names?:string[]}>('/api/contributors',60_000)
      .then(payload=>{if(active&&Array.isArray(payload.names))setNames(payload.names.filter(n=>typeof n==='string'&&!!n.trim()));})
      .catch(()=>{});
    return ()=>{active=false;};
  },[]));
  return <footer style={{padding:'18px 8px 14px',marginTop:18,textAlign:'center',fontFamily:'system-ui, sans-serif',fontSize:12,lineHeight:1.6,color:'#546771',borderTop:'1px solid #dce6e8',display:'flex',flexDirection:'column',alignItems:'center',gap:6}}>
    {names.length > 0 && <div>
      Contributed by {names.map((name,index)=><span key={name}>{index>0?', ':null}<bdi>{name}</bdi></span>)}
    </div>}
    <div style={{display:'flex',gap:16,fontSize:12}}>
      <Link href="/privacy" style={{color:'#546771',textDecoration:'none'}}>Privacy</Link>
      <Link href="/admin" style={{color:'#546771',textDecoration:'none'}}>Admin</Link>
    </div>
  </footer>;
}
