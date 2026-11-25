import { Pressable, Text, TextInput, View } from 'react-native';
import { useState, type ReactNode } from 'react';

/** Keep even a 75-shiur collection inside the shelf. Search covers every page. */
export function StackBrowser<T extends {id:string;title?:string}>({items,render}:{items:T[];render:(item:T)=>ReactNode}) {
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const matches=items.filter(r=>(r.title||'').toLowerCase().includes(query.trim().toLowerCase()));
  const pages=Math.max(1,Math.ceil(matches.length/3));
  const index=Math.min(page,pages-1);
  const button=(label:string,dir:number,disabled:boolean)=><Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={()=>setPage(index+dir)} style={{minHeight:44,justifyContent:'center',paddingHorizontal:10,opacity:disabled ? 0.35 : 1}}><Text style={{color:'#096969',fontWeight:'700'}}>{label}</Text></Pressable>;
  return <View style={{backgroundColor:'#fff',borderRadius:12,padding:8,gap:6}}>
    <TextInput accessibilityLabel="Find a shiur in this stack" placeholder="Find a shiur in this stack" placeholderTextColor="#546a74" value={query} onChangeText={v=>{setQuery(v);setPage(0)}} style={{backgroundColor:'#edf4f2',color:'#153847',borderRadius:10,paddingHorizontal:12,minHeight:44}}/>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>{button('Previous',-1,index===0)}<Text accessibilityLiveRegion="polite" style={{color:'#284851'}}>{matches.length?index*3+1:0}–{Math.min(index*3+3,matches.length)} of {matches.length}</Text>{button('Next',1,index+1>=pages)}</View>
    {matches.slice(index*3,index*3+3).map(r=><View key={r.id}>{render(r)}</View>)}{!matches.length&&<Text style={{color:'#34515c',padding:10}}>No matching shiurim.</Text>}
  </View>;
}
