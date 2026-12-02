#!/usr/bin/env python3
"""Prepare public release files from an already signed APK; never reads signing keys."""
import argparse, hashlib, json, pathlib, re, shutil, subprocess
p=argparse.ArgumentParser()
p.add_argument("apk",type=pathlib.Path);p.add_argument("public",type=pathlib.Path)
p.add_argument("--apksigner",required=True);p.add_argument("--aapt2",required=True)
a=p.parse_args()
result=subprocess.run([a.apksigner,"verify","--print-certs",str(a.apk)],check=True,capture_output=True,text=True).stdout
cert="292b18fb42ab6b598c184703b9448d12fee58122a566ebefb28c0e311abe5521"
if "certificate SHA-256 digest: "+cert not in result:raise SystemExit("Wrong signing certificate")
badging=subprocess.run([a.aapt2,"dump","badging",str(a.apk)],check=True,capture_output=True,text=True).stdout
match=re.search(r"package: name='com.shivtitorah.go' versionCode='(\d+)' versionName='([^']+)'",badging)
if not match:raise SystemExit("Wrong or missing package/version")
version=int(match[1]);name=match[2]
size=a.apk.stat().st_size
if not 0<size<=128*1024*1024:raise SystemExit("APK outside allowed size")
target=a.public/"go-updates";target.mkdir(parents=True,exist_ok=True)
feed=target/"latest.json"
if feed.exists() and json.loads(feed.read_text())["versionCode"]>=version:raise SystemExit("Version must increase")
filename=f"Shivti-Go-{name}.apk"
shutil.copyfile(a.apk,target/filename)
data=dict(packageName="com.shivtitorah.go",versionCode=version,versionName=name,bytes=size,
 sha256=hashlib.sha256(a.apk.read_bytes()).hexdigest(),
 url="https://darchei-torah.onrender.com/go-updates/"+filename)
temporary=feed.with_suffix(".tmp");temporary.write_text(json.dumps(data,indent=2)+"\n");temporary.replace(feed)
print(f"Prepared signed release {version}: {filename}")
