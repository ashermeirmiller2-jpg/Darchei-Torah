package com.shivtitorah.go;
import android.webkit.*;
import android.net.Uri;
import java.io.*;
import java.util.*;
import org.json.*;
/** Read-only public catalog and media for the cached Shivti website. */
final class OfflineSite {
 private final CatalogStore store;
 private final Map<String,Recording> urls=new HashMap<>(), ids=new HashMap<>(), covers=new HashMap<>();
 private final byte[] home;
 OfflineSite(CatalogStore store) {
  this.store=store;
  JSONObject payload=store.cached();
  for(Recording r:store.downloads()){
   urls.put(r.url,r); ids.put(r.id,r);
   for(String field:new String[]{"rabbiPhotoUrl","coverUrl"}){
    String s=r.json.optString(field); if(s.startsWith("/api/"))s=CatalogStore.API+s;
    if(!s.isEmpty() && store.coverFile(r).isFile())covers.put(s,r);
   }
  }
  try{
   for(String k:new String[]{"recordings","featuredShiurim"}){
    JSONArray src=payload.optJSONArray(k);if(src==null)continue;JSONArray available=new JSONArray();
    for(int i=0;i<src.length();i++){JSONObject item=src.optJSONObject(i);if(item!=null&&ids.containsKey(item.optString("id")))available.put(item);}
    payload.put(k,available);
   }
  }catch(JSONException ignored){}
  home=payload.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
 }
 WebResourceResponse answer(WebResourceRequest req) {
  if(!"GET".equals(req.getMethod()))return null;
  Uri u=req.getUrl();String address=u.toString();Map<String,String> h=new HashMap<>();
  h.put("Access-Control-Allow-Origin","*");h.put("Cache-Control","no-store");
  try{
   if(req.isForMainFrame() && "https".equals(u.getScheme()) && "shivtitorah.com".equals(u.getHost()) && "/".equals(u.getPath()) && store.shellFile().isFile())
    return new WebResourceResponse("text/html","UTF-8",200,"OK",h,new FileInputStream(store.shellFile()));
   if("https".equals(u.getScheme())&&Arrays.asList("darchei-torah.onrender.com","shivtitorah.com","www.shivtitorah.com").contains(u.getHost())&&"/api/home".equals(u.getPath()))
    return new WebResourceResponse("application/json","UTF-8",200,"OK",h,new ByteArrayInputStream(home));
   Recording r=urls.get(address);if(r==null)r=ids.get(DownloadRequest.recordingId(address));
   if(r==null){Recording cover=covers.get(address);if(cover==null)return null;
    BufferedInputStream image=new BufferedInputStream(new FileInputStream(store.coverFile(cover)));String mime=java.net.URLConnection.guessContentTypeFromStream(image);
    return new WebResourceResponse(mime==null?"image/jpeg":mime,null,200,"OK",h,image);}
   File f=store.audioFile(r);long size=f.length(),start=0,end=size-1; if(!f.isFile())return null;
   String range=null;for(Map.Entry<String,String> pair:req.getRequestHeaders().entrySet())if("Range".equalsIgnoreCase(pair.getKey()))range=pair.getValue();
   if(range!=null){java.util.regex.Matcher m=java.util.regex.Pattern.compile("bytes=(\\d+)-(\\d*)").matcher(range);
    if(!m.matches())return null;start=Long.parseLong(m.group(1));if(!m.group(2).isEmpty())end=Math.min(end,Long.parseLong(m.group(2)));
    if(start>end){h.put("Content-Range","bytes */"+size);return new WebResourceResponse("text/plain",null,416,"Range Not Satisfiable",h,new ByteArrayInputStream(new byte[0]));}
    h.put("Content-Range","bytes "+start+"-"+end+"/"+size);}
   long length=end-start+1;h.put("Content-Length",Long.toString(length));h.put("Accept-Ranges","bytes");
   FileInputStream in=new FileInputStream(f);in.getChannel().position(start);
   InputStream bounded=new FilterInputStream(in){long left=length;public int read(byte[] b,int o,int n)throws IOException{if(left==0)return -1;int got=super.read(b,o,(int)Math.min(n,left));if(got>0)left-=got;return got;}public int read()throws IOException{if(left==0)return -1;int v=super.read();if(v>=0)left--;return v;}};
   return new WebResourceResponse(r.json.optString("mimeType","audio/mpeg"),null,range==null?200:206,range==null?"OK":"Partial Content",h,bounded);
  }catch(Exception invalid){return null;}
 }
}
