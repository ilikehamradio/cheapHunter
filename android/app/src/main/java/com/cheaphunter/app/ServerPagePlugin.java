package com.cheaphunter.app;

import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Server settings: shows a page of the user's own forecast server in a screen of its own (ServerPageActivity), signed in
 * with a one-time code that src/lib/forecastServer.ts got from the server. The code is handed to the screen in memory
 * (never in the Intent, which Android may keep in its task records) and sent in the body of a POST, never in a web
 * address. open() resolves when the screen closes; the screen has cleared the server's sign-in cookies and the page's
 * saved data by then. clear() does the same for a server (unpairing, another server paired).
 */
@CapacitorPlugin(name = "ServerPage")
public class ServerPagePlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url", "");
        String code = call.getString("code", "");
        if (!ServerPageActivity.isWebAddress(url) || code == null || code.isEmpty()) {
            call.reject("Not a server address or no sign-in code");
            return;
        }
        // the Settings section to open first (e.g. "location"): a plain word only, or none
        String section = call.getString("section", "");
        ServerPageActivity.hand(url, code, section != null && section.matches("[a-z]{1,20}") ? section : "");
        Intent i = new Intent(getContext(), ServerPageActivity.class);
        i.putExtra(ServerPageActivity.EXTRA_TITLE, call.getString("title", "Server settings"));
        startActivityForResult(call, i, "closed");
    }

    @ActivityCallback
    private void closed(PluginCall call, ActivityResult result) {
        if (call != null) call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        String url = call.getString("url", "");
        if (!ServerPageActivity.isWebAddress(url)) {
            call.resolve();
            return;
        }
        getBridge().executeOnMainThread(() -> {
            ServerPageData.clear(getContext(), url);
            call.resolve();
        });
    }
}
