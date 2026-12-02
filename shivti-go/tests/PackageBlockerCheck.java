package com.shivtitorah.go;
import java.util.*;
public class PackageBlockerCheck {
 static class Fake implements PackageBlocker.Access {
  Set<String> hidden=new HashSet<>(),recorded=new HashSet<>();
  String fail="",lie="",failRecord="";
  public boolean hidden(String p){return hidden.contains(p);}
  public void record(String p){if(p.equals(failRecord))throw new IllegalStateException("disk error");recorded.add(p);}
  public boolean hide(String p){
    if(!recorded.contains(p))throw new AssertionError("Mutation before recovery record");
    if(p.equals(fail))return false;
    if(!p.equals(lie))hidden.add(p);return true;
  }
 }
 static void reject(Fake f){
  try{PackageBlocker.block(Arrays.asList("chrome","zemer","recorder"),f);throw new AssertionError("Unprotected settings allowed");}
  catch(IllegalStateException expected){}
 }
 public static void main(String[] args){
  Fake f=new Fake();f.hidden.add("already-hidden");
  PackageBlocker.block(Arrays.asList("already-hidden","chrome","zemer","recorder"),f);
  if(f.recorded.contains("already-hidden")||f.recorded.size()!=3||f.hidden.size()!=4)throw new AssertionError();
  PackageBlocker.block(Arrays.asList("already-hidden","chrome","zemer","recorder"),f);
  Fake failed=new Fake();failed.fail="zemer";reject(failed);if(failed.hidden.contains("recorder"))throw new AssertionError();
  Fake lied=new Fake();lied.lie="zemer";reject(lied);
  Fake disk=new Fake();disk.failRecord="zemer";reject(disk);if(disk.hidden.contains("zemer"))throw new AssertionError();
  System.out.println("PASS: verified app blocking, recovery-before-mutation, idempotence, preserving pre-hidden apps, refusal, lying firmware and persistence failure.");
 }
}
