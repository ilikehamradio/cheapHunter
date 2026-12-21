package com.cheaphunter.app;

import android.graphics.Color;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The color behind the status bar and the button / gesture bar. With an Android WebView older than 140, Capacitor
 * keeps the page out from under those bars by padding, and the padding shows the window's own background, which
 * was always white: with the app's dark appearance that meant white bars with white icons (found on an emulator).
 * lib/theme.ts sets it to the page background whenever the appearance changes.
 */
@CapacitorPlugin(name = "WindowBackground")
public class WindowBackgroundPlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        String color = call.getString("color", "");
        final int c;
        try {
            c = Color.parseColor(color);
        } catch (IllegalArgumentException e) {
            call.reject("not a color: " + color);
            return;
        }
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().setBackgroundColor(c);
            if (getBridge().getWebView().getParent() instanceof android.view.View) ((android.view.View) getBridge().getWebView().getParent()).setBackgroundColor(c);
            call.resolve();
        });
    }
}
