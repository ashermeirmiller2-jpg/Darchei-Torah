package com.shivtitorah.go;
import org.json.JSONObject;
public class UpdateReleaseCheck {
 static JSONObject valid()throws Exception{return new JSONObject().put("packageName","com.shivtitorah.go").put("versionCode",14).put("bytes",320000).put("sha256","a".repeat(64)).put("url",UpdateRelease.ROOT+"Shivti-Go-0.14.0.apk");}
 static void reject(JSONObject json){try{new UpdateRelease(json);throw new AssertionError("Invalid feed accepted");}catch(IllegalArgumentException expected){}}
 public static void main(String[] args)throws Exception{
   if(new UpdateRelease(valid()).version!=14)throw new AssertionError();
   reject(valid().put("packageName","com.unrelated.app"));
   reject(valid().put("bytes",UpdateRelease.MAX_BYTES+1));
   reject(valid().put("bytes",0));reject(valid().put("versionCode",-1));
   reject(valid().put("sha256","bad"));reject(valid().put("sha256","A".repeat(64)));
   for(String bad:new String[]{"http://darchei-torah.onrender.com/go-updates/a.apk",
     "https://evil.example/go-updates/a.apk","https://darchei-torah.onrender.com.evil.example/go-updates/a.apk",
     "https://user@darchei-torah.onrender.com/go-updates/a.apk",
     "https://darchei-torah.onrender.com:444/go-updates/a.apk",
     UpdateRelease.ROOT+"../secret",UpdateRelease.ROOT+"%2e%2e/secret",
     UpdateRelease.ROOT+"a.apk?token=other",UpdateRelease.ROOT+"a.apk#other",
     "https://darchei-torah.onrender.com/api/a.apk"})reject(valid().put("url",bad));
   System.out.println("PASS: update feed bounds, package, version, hash format and 10 untrusted URL cases.");
 }
}
