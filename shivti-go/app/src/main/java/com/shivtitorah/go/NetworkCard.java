package com.shivtitorah.go;
import android.app.*;
import android.content.*;
final class NetworkCard {
 static PendingIntent open(Context c,String name,int id) { return PendingIntent.getActivity(c,id,new Intent(c,MainActivity.class).putExtra("shivtiControl",name).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT); }
 static void show(Context c) {
 NotificationManager m=c.getSystemService(NotificationManager.class);
 m.createNotificationChannel(new NotificationChannel("player_connections","Player connections",NotificationManager.IMPORTANCE_LOW));
 m.notify(901,new Notification.Builder(c,"player_connections").setSmallIcon(R.drawable.ic_shivti).setContentTitle("Player connections").setContentText("Wi-Fi and Bluetooth").setOnlyAlertOnce(true).setOngoing(true).setContentIntent(open(c,"wifi",93)).addAction(0,"Wi-Fi",open(c,"wifi",93)).addAction(0,"Bluetooth",open(c,"bluetooth",94)).build());
 }
}