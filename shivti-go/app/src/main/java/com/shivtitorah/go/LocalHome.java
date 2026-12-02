package com.shivtitorah.go;

import java.util.*;
import org.json.*;

/** App-bundled UI; catalog, covers and audio synchronize independently. */
final class LocalHome {
  static String render(JSONObject catalog, List<Recording> records, Set<String> saved) {
    JSONArray data = new JSONArray();
    Set<String> featured = new HashSet<>();
    JSONArray f = catalog.optJSONArray("featuredShiurim");
    if (f != null)
      for (int i = 0; i < f.length(); i++) {
        JSONObject r = f.optJSONObject(i);
        if (r != null) featured.add(r.optString("id"));
      }
    List<Recording> ordered = new ArrayList<>(records);
    ordered.sort(Comparator.comparing(r -> !featured.contains(r.id)));
    for (Recording r : ordered)
      try {
        data.put(
            new JSONObject()
                .put("id", r.id)
                .put("title", r.title)
                .put("rabbi", r.rabbi)
                .put("category", r.category)
                .put("key", r.fileKey())
                .put("saved", saved.contains(r.id))
                .put("art", r.json.optString("coverUrl", r.json.optString("rabbiPhotoUrl", "")))
                .put("featured", featured.contains(r.id)));
      } catch (JSONException ignored) {
      }
    return """
<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#f5f8fb;color:#102b45;font:16px sans-serif}header{padding:12px;background:#102b45;color:white;font:bold 22px Georgia}nav{padding:8px;display:flex;gap:10px;flex-wrap:wrap}a{color:inherit}input,select,button{font:inherit;padding:10px;max-width:95%;box-sizing:border-box}input{width:100%}.tools{padding:8px;display:grid;gap:8px}h2{font:700 21px Georgia;margin:12px}.card{display:flex;gap:12px;padding:12px;margin:8px;background:white;border-radius:12px;text-decoration:none;min-height:52px}.card img{width:48px;height:56px;object-fit:cover}.meta{font-size:13px;color:#52687c;margin-top:6px}#more{margin:12px}#empty{padding:12px}</style></head><body>
<header>Shivti Torah</header><nav><a href="shivti-go://controls">Settings</a><a href="shivti-go://storage">Storage</a></nav>
<div class="tools"><input id="q" placeholder="Search shiurim or rabbis"><select id="r"><option value="">All rabbis</option></select><select id="c"><option value="">All categories</option></select></div>
<div id="list"></div><button id="more">Show more</button><div id="empty"></div>
<script>
const rows=DATA;let count=40;
const $=id=>document.getElementById(id);
for(const [id,key] of [['r','rabbi'],['c','category']])for(const value of [...new Set(rows.map(x=>x[key]))].sort()){const o=document.createElement('option');o.value=value;o.textContent=value;$(id).append(o)}
function draw(){const q=$('q').value.toLowerCase(),r=$('r').value,c=$('c').value;
const match=rows.filter(x=>(!r||x.rabbi===r)&&(!c||x.category===c)&&(!q||(x.title+' '+x.rabbi+' '+x.category).toLowerCase().includes(q)));
$('list').replaceChildren();let group='';
for(const x of match.slice(0,count)){const next=q||r||c?'Shiurim':x.featured?'Featured shiurim':'All shiurim';if(next!==group){group=next;const h=document.createElement('h2');h.textContent=next;$('list').append(h)}
const a=document.createElement('a');a.className='card';a.href='shivti-go://play?id='+encodeURIComponent(x.id);
const img=document.createElement('img');img.loading='lazy';img.src='https://covers.shivti.local/'+x.key;img.onerror=()=>{img.onerror=()=>img.style.visibility='hidden';const a=x.art||'';if(a.startsWith('https://'))img.src=a;else if(a.startsWith('/api/'))img.src='https://darchei-torah.onrender.com'+a;else img.style.visibility='hidden'};a.append(img);
const copy=document.createElement('div'),title=document.createElement('strong'),meta=document.createElement('div');title.textContent=x.title;meta.className='meta';meta.textContent=x.rabbi+' · '+x.category+(x.saved?' · Downloaded':'');copy.append(title,meta);a.append(copy);$('list').append(a)}
$('more').hidden=match.length<=count;$('empty').textContent=rows.length?'':'Connect to Wi-Fi once to save your shiur library.'}
for(const id of ['q','r','c'])$(id).addEventListener('input',()=>{count=40;draw()});
$('more').onclick=()=>{count+=40;draw()};draw();
</script></body></html>
"""
        .replace("DATA", data.toString().replace("<", "\\u003c"));
  }
}
