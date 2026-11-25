import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { PublicRecordingList, type Recording } from '@/components/public-site';
import { fetchPublicJson, getCachedPublicJson } from '@/lib/public-api-cache';

type Category={id:string;name:string;description?:string;calendarDate?:string|null;calendarTime?:string|null;timeZone?:string};
type Payload={category:Category;subcategories:Category[];recordings?:Recording[]};
function Contents({id}:{id:string}){
  const path='/api/categories/'+encodeURIComponent(id);
  const [data,setData]=useState<Payload|undefined>(()=>{
    const cached=getCachedPublicJson<Payload>(path,true)||getCachedPublicJson<Payload>(path+'?navigation=1',true);
    if(cached)return cached;
    const home=getCachedPublicJson<{categories?:Array<Category & {parentId?:string}>}>('/api/home?summary=1',true);
    const category=home?.categories?.find(c=>c.id===id);
    return category?{category,subcategories:home?.categories?.filter(c=>c.parentId===id)||[]}:undefined;
  });
  const [attempt,retry]=useState(0);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    setError(false);
    if(!getCachedPublicJson(path)) void fetchPublicJson<Payload>(path+'?navigation=1').then(nav=>{if(active)setData(old=>old?.recordings?old:nav)}).catch(()=>{});
    void fetchPublicJson<Payload>(path).then(full=>{if(active)setData(full)}).catch(()=>{if(active)setError(true)});
    return ()=>{active=false};
  },[path,attempt]);
  return <View style={{flex:1}}>{error && <Pressable onPress={()=>retry(n=>n+1)} style={{padding:16}}><Text>Couldn’t refresh these shiurim. Tap to retry.</Text></Pressable>}{data?<PublicRecordingList title={data.category.name} description={data.category.description} subcategories={data.subcategories} recordings={data.recordings||[]} pending={!data.recordings&&!error} calendarDate={data.category.calendarDate} calendarTime={data.category.calendarTime} timeZone={data.category.timeZone}/>:!error&&<ActivityIndicator style={{marginTop:40}}/>}</View>;
}
export default function CategoryPage(){const {id}=useLocalSearchParams<{id:string}>();return <Contents key={id} id={id||''}/>}
