package kz.oqushy.compass;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Keeps the reminders app.js sends and sets one system alarm for each. */
final class Reminders {
    private static final String CHANNEL = "reminders";
    private static final long DAY = 24L * 60 * 60 * 1000;

    private Reminders() {}

    static synchronized void replace(Context c, String json) {
        List<JSONObject> next = parse(json);
        long now = System.currentTimeMillis();
        for (JSONObject old : load(c)) {
            if (has(next, old.optString("id"))) continue;
            // app.js drops a reminder the moment it is due. Its alarm may still be on the way, so let it arrive.
            long late = now - old.optLong("at");
            if (late >= 0 && late < 60_000) next.add(old);
            else alarms(c).cancel(alarmIntent(c, old.optString("id")));
        }
        store(c, next);
        for (JSONObject r : next) schedule(c, r);
    }

    /** After logging out, nothing of that person's should show up, including what is already in the shade. */
    static synchronized void clear(Context c) {
        for (JSONObject r : load(c)) alarms(c).cancel(alarmIntent(c, r.optString("id")));
        store(c, new ArrayList<>());
        manager(c).cancelAll();
    }

    /** Alarms do not survive a restart or an update. Ones missed while the phone was off are shown late, up to a day. */
    static synchronized void restore(Context c) {
        long now = System.currentTimeMillis();
        List<JSONObject> keep = new ArrayList<>();
        for (JSONObject r : load(c)) {
            if (r.optLong("at") > now) {
                keep.add(r);
                schedule(c, r);
            } else if (now - r.optLong("at") < DAY) {
                show(c, r);
            }
        }
        store(c, keep);
    }

    static synchronized void fire(Context c, String id) {
        List<JSONObject> keep = new ArrayList<>();
        for (JSONObject r : load(c)) {
            if (r.optString("id").equals(id)) show(c, r);
            else keep.add(r);
        }
        store(c, keep);
    }

    static boolean allowed(Context c) {
        NotificationManager nm = manager(c);
        if (!nm.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
        return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private static void schedule(Context c, JSONObject r) {
        AlarmManager am = alarms(c);
        PendingIntent pi = alarmIntent(c, r.optString("id"));
        // Android 12 lets people switch exact alarms off. Then the reminder can come some minutes late.
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.optLong("at"), pi);
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.optLong("at"), pi);
        }
    }

    private static PendingIntent alarmIntent(Context c, String id) {
        // The id sits in the address because Android ignores extras when it compares two intents.
        Intent i = new Intent(c, ReminderReceiver.class).setAction(ReminderReceiver.FIRE).setData(Uri.fromParts("oqushy", id, null));
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void show(Context c, JSONObject r) {
        NotificationManager nm = manager(c);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Task reminders", NotificationManager.IMPORTANCE_HIGH));
            b = new Notification.Builder(c, CHANNEL);
        } else {
            b = new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(r.optString("id"), 1, b.setSmallIcon(R.drawable.ic_reminder).setColor(0xFF2F5DA8)
                .setContentTitle(r.optString("title")).setContentText(r.optString("text"))
                .setContentIntent(open).setAutoCancel(true).build());
    }

    private static boolean has(List<JSONObject> list, String id) {
        for (JSONObject r : list) if (r.optString("id").equals(id)) return true;
        return false;
    }

    private static List<JSONObject> load(Context c) {
        return parse(prefs(c).getString("list", "[]"));
    }

    private static void store(Context c, List<JSONObject> list) {
        prefs(c).edit().putString("list", new JSONArray(list).toString()).commit();
    }

    private static List<JSONObject> parse(String json) {
        List<JSONObject> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i));
        } catch (JSONException e) {
            return new ArrayList<>();
        }
        return out;
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    private static AlarmManager alarms(Context c) {
        return (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
    }

    private static NotificationManager manager(Context c) {
        return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
    }
}
