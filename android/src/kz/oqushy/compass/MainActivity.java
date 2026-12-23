package kz.oqushy.compass;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

/** Shows the web app from the files inside the APK. */
public class MainActivity extends Activity {
    // A made-up https address: localStorage and the crypto that sign-in needs only work on a secure origin.
    // app.js checks for the same name.
    private static final String HOST = "app.oqushy.local";
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.parseColor("#FBDDE8"));
        frame.addView(web);
        setContentView(frame);

        // Android 15 draws apps under the status bar and the keyboard, so leave room for both.
        if (Build.VERSION.SDK_INT >= 30) {
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets i = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setWebViewClient(new Client());
        web.addJavascriptInterface(new Phone(), "OqushyPhone");

        if (state == null || web.restoreState(state) == null) web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        tellPage();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        tellPage();
    }

    private void tellPage() {
        web.evaluateJavascript("window.dispatchEvent(new Event('oqushy-notifications'))", null);
    }

    /** What app.js can call. Only pages from HOST load in this WebView, so no other site can reach it. */
    private class Phone {
        @JavascriptInterface
        public void setReminders(String json) {
            Reminders.replace(getApplicationContext(), json);
        }

        @JavascriptInterface
        public void clearReminders() {
            Reminders.clear(getApplicationContext());
        }

        @JavascriptInterface
        public boolean notificationsOn() {
            return Reminders.allowed(getApplicationContext());
        }

        /** fromButton: also open the system settings when Android will not show its question again. */
        @JavascriptInterface
        public void askNotifications(boolean fromButton) {
            runOnUiThread(() -> ask(fromButton));
        }
    }

    private void ask(boolean fromButton) {
        if (Reminders.allowed(this)) return;
        boolean asked = getPreferences(MODE_PRIVATE).getBoolean("asked", false);
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && (!asked || (fromButton && shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)))) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply();
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else if (fromButton) {
            Intent i = Build.VERSION.SDK_INT >= 26
                    ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                    : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
            startActivity(i);
        }
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String path;
            if (HOST.equals(u.getHost())) path = "www" + u.getPath();
            else if ("cdn.jsdelivr.net".equals(u.getHost())) path = "lib/supabase.js";
            else return null;
            try {
                WebResourceResponse res = new WebResourceResponse(mime(path), "utf-8", getAssets().open(path));
                // index.html loads the library with crossorigin, which needs this header.
                res.setResponseHeaders(Collections.singletonMap("Access-Control-Allow-Origin", "*"));
                return res;
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (HOST.equals(r.getUrl().getHost())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
            } catch (ActivityNotFoundException e) {
                // No browser on this device, so there is nowhere to open the link.
            }
            return true;
        }
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }
}
