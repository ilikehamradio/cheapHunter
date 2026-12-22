package com.cheaphunter.app;

import android.util.Log;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewFeature;

/**
 * Android System WebView (the engine that draws every screen of the app) asks Google's autofill server
 * (content-autofill.googleapis.com) what kind of field a text box is, as soon as one is used. Android's
 * autofill settings, the WebView's autofill flags and HTML autocomplete attributes don't stop it. This sends
 * that one host, and only it, to a closed local port, so the request fails on the phone and never leaves it.
 * Every other address stays direct. Applies to every WebView in the app (map, Server settings).
 */
final class WebViewAutofillBlock {
    /** The host WebView's autofill lookups go to. */
    static final String HOST = "content-autofill.googleapis.com";
    /** A closed port: nothing listens on 9 (discard) on a phone, and apps can't bind ports below 1024. */
    static final String CLOSED_PROXY = "127.0.0.1:9";

    private WebViewAutofillBlock() {}

    /** @return false if this phone's WebView is too old to route one host on its own (the request then still goes). */
    static boolean apply() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)
            || !WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE_REVERSE_BYPASS)) {
            Log.w("CheapHunter", "WebView can't block its autofill lookups (too old)");
            return false;
        }
        ProxyConfig cfg = new ProxyConfig.Builder()
            .addProxyRule(CLOSED_PROXY)
            // reverse bypass: only the hosts listed here use the proxy, everything else goes direct
            .addBypassRule(HOST)
            .setReverseBypassEnabled(true)
            // no implicit rules, so localhost (the dev server) is never sent to the closed port
            .removeImplicitRules()
            .build();
        ProxyController.getInstance().setProxyOverride(cfg, Runnable::run, () -> {});
        return true;
    }
}
