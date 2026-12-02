package com.shivtitorah.go;
import org.json.*;import java.util.*;import java.nio.file.*;
public class LocalHomeCheck {
 public static void main(String[] args)throws Exception{
  JSONObject first=new JSONObject().put("id","1").put("title","ordinary").put("streamUrl","https://example.org/1.mp3");
  JSONObject second=new JSONObject().put("id","2").put("title","</script><script>alert('x')</script>").put("streamUrl","https://example.org/2.mp3");
  String html=LocalHome.render(new JSONObject().put("featuredShiurim",new JSONArray().put(second)),Arrays.asList(new Recording(first),new Recording(second)),Set.of("2"));
  if(html.contains("alert('x')</script>")||html.contains("Carousel")||html.contains("Offline library"))throw new AssertionError();
  String js=html.substring(html.indexOf("<script>")+8,html.indexOf("</script>"));
  String raw=js.substring(js.indexOf("const rows=")+11,js.indexOf(";let count"));
  JSONArray rows=new JSONArray(raw);
  if(!rows.getJSONObject(0).getString("id").equals("2")||!rows.getJSONObject(0).getBoolean("saved"))throw new AssertionError("featured/saved metadata");

  Files.writeString(Path.of("/tmp/local-home-test.js"),js);
  System.out.println("PASS: unified bundled home builds with featured, downloaded metadata and escaped script content.");
 }
}
