package com.cheaphunter.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // before the bridge creates the WebView: keep WebView's autofill lookups on the phone
        WebViewAutofillBlock.apply();
        // app-local plugins must be registered before the bridge starts
        registerPlugin(NotificationPermissionPlugin.class);
        registerPlugin(IncomingLocationPlugin.class);
        registerPlugin(BackupTargetPlugin.class);
        registerPlugin(GalleryLoadingPlugin.class);
        registerPlugin(WindowBackgroundPlugin.class);
        registerPlugin(ServerPagePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
