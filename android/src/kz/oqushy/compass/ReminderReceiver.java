package kz.oqushy.compass;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Wakes up for a due reminder, and after a restart or an update. */
public class ReminderReceiver extends BroadcastReceiver {
    static final String FIRE = "kz.oqushy.compass.REMINDER";

    @Override
    public void onReceive(Context c, Intent i) {
        if (FIRE.equals(i.getAction()) && i.getData() != null) Reminders.fire(c, i.getData().getSchemeSpecificPart());
        else Reminders.restore(c);
    }
}
