import { newestStackRecordingFirst } from '@/lib/parsha-groups';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { Image } from 'expo-image';
import { apiUrl } from '@/lib/api';

export function StackBrowser<T extends {id:string;title?:string}>({items,render,title,cover,onClose}:{items:T[];render:(item:T)=>ReactNode;title:string;cover?:string|null;onClose:()=>void}) {
  const [query,setQuery]=useState('');
  const matches=useMemo(()=>[...items].sort(newestStackRecordingFirst).filter(r=>(r.title||'').toLowerCase().includes(query.trim().toLowerCase())),[items,query]);
  return <Modal visible transparent animationType="none" onRequestClose={onClose}>
    <View style={s.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false}/>
      <View accessibilityViewIsModal style={s.panel}>
        <View style={s.header}>
          {cover && <Image source={apiUrl(cover)} contentFit="cover" style={s.image}/>}
          <View style={s.copy}><Text style={s.kicker}>SHIUR COLLECTION</Text><Text accessibilityRole="header" style={s.heading}>{title}</Text><Text style={s.caption}>{items.length} shiurim</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close collection" onPress={onClose} style={s.close}><Text style={s.closeText}>×</Text></Pressable>
        </View>
        <TextInput accessibilityLabel="Search this collection" placeholder="Search titles in this collection" placeholderTextColor="#526c70" style={s.input} value={query} onChangeText={setQuery}/>
        <Text accessibilityLiveRegion="polite" style={s.count}>{query.trim()?matches.length+' matches':'All shiurim'}</Text>
        <FlatList data={matches} keyExtractor={item=>item.id} renderItem={({item})=><View style={s.row}>{render(item)}</View>} keyboardShouldPersistTaps="handled" initialNumToRender={8} maxToRenderPerBatch={8} style={{flex:1}} contentContainerStyle={{paddingHorizontal:16,paddingBottom:16}} ListEmptyComponent={<Text style={s.count}>No shiurim match that search.</Text>}/>
      </View>
    </View>
  </Modal>;
}

const s=StyleSheet.create({
  overlay:{flex:1,alignItems:'center',justifyContent:'center',padding:12,backgroundColor:'rgba(12,34,50,0.62)'},
  panel:{width:'100%',maxWidth:600,height:'85%',maxHeight:720,borderRadius:22,backgroundColor:'#f7faf9',overflow:'hidden'},
  header:{padding:18,backgroundColor:'#123e44',flexDirection:'row',alignItems:'center',gap:12},
  copy:{flex:1},image:{height:64,width:64,borderRadius:12,backgroundColor:'#26575a'},kicker:{color:'#aee0d1',fontSize:10,fontWeight:'800',letterSpacing:1.5},
  heading:{color:'#fff',fontWeight:'700',fontSize:23},caption:{color:'#d1e6df',marginTop:3},
  close:{width:44,height:44,justifyContent:'center',alignItems:'center',borderRadius:22,backgroundColor:'#28555b'},closeText:{fontSize:26,color:'#fff'},
  input:{marginHorizontal:16,marginTop:14,minHeight:46,paddingHorizontal:12,backgroundColor:'#e7f0ed',borderRadius:10,color:'#153847'},
  count:{color:'#466268',fontWeight:'600',marginHorizontal:16,marginVertical:10},
  row:{borderBottomWidth:1,borderColor:'#dbe8e3',paddingVertical:10},
});
