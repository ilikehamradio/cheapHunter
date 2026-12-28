package com.cheaphunter.app;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        dropOldShare(savedInstanceState);
        // before the bridge creates the WebView: keep WebView's autofill lookups on the phone
        WebViewAutofillBlock.apply();
        // app-local plugins must be registered before the bridge starts
        registerPlugin(NotificationPermissionPlugin.class);
        registerPlugin(IncomingLocationPlugin.class);
        registerPlugin(BackupTargetPlugin.class);
        registerPlugin(GalleryLoadingPlugin.class);
        registerPlugin(WindowBackgroundPlugin.class);
        registerPlugin(ServerPagePlugin.class);
        registerPlugin(PhotoPickPlugin.class);
        registerPlugin(PhotoOutPlugin.class);
        super.onCreate(savedInstanceState);
        // the page draws under the status and navigation bars on every Android version (Android 15+ already does);
        // Capacitor's SystemBars keeps the content clear of them (capacitor.config.ts, insetsHandling)
        EdgeToEdge.enable(this);
        if (bridge != null) bridge.addWebViewListener(new RendererRecovery(this));
    }

    /**
     * The link or photos that first opened the app stay in Android's note of the screen: reopening it from the recent
     * apps, or Android bringing it back after closing it to free memory, hands them over again. They were opened then;
     * now it's a plain start. (Something shared at that very moment comes on its own, in onNewIntent.)
     */
    private void dropOldShare(Bundle savedInstanceState) {
        Intent i = getIntent();
        boolean fromRecents = i != null && (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (savedInstanceState != null || fromRecents) setIntent(new Intent(Intent.ACTION_MAIN));
    }

    /**
     * Back from another app: have the WebView draw itself again. Some phones hand back a web view that shows nothing
     * (a black screen) until something on the page changes; the page does its own repaint too (lib/resumeRecovery.ts).
     */
    @Override
    public void onResume() {
        super.onResume();
        if (bridge == null || bridge.getWebView() == null) return;
        WebView web = bridge.getWebView();
        web.post(web::invalidate);
    }

    /**
     * The page's renderer can be stopped by Android while the app is in the background (to free memory), or can crash.
     * A WebView whose renderer is gone can't draw anything again, and without this Android closes the whole app. A new
     * screen with a fresh WebView instead: the app opens again on the map, with everything saved still there.
     */
    static final class RendererRecovery extends WebViewListener {
        private final MainActivity activity;

        RendererRecovery(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (activity.isFinishing() || activity.isDestroyed()) return true;
            // the dead WebView is taken down (detached, then destroyed by the bridge) as the screen is rebuilt
            activity.runOnUiThread(activity::recreate);
            return true;
        }
    }
}
