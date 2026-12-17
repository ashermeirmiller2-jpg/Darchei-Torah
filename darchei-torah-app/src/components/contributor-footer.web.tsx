import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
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
  if(!names.length)return null;
  return <footer style={{padding:'15px 8px 10px',marginTop:14,textAlign:'center',fontFamily:'system-ui, sans-serif',fontSize:12,lineHeight:1.5,color:'#546771',borderTop:'1px solid #dce6e8'}}>
    Contributed by {names.map((name,index)=><span key={name}>{index>0?', ':null}<bdi>{name}</bdi></span>)}
  </footer>;
}
