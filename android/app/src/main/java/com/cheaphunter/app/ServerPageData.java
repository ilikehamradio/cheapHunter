package com.cheaphunter.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;

/**
 * Forget what a forecast server's page (Server settings, ServerPageActivity) left in the app's WebView storage: its
 * sign-in cookies, and everything it saved for its address (localStorage, IndexedDB, Cache Storage), so the last
 * camera, selection and theme don't outlive the visit or the pairing. Only that server's address: the app's own pages
 * (https://localhost) are never touched.
 *
 * WebStorage.deleteOrigin alone leaves localStorage in place on current WebViews, so the page's storage is also
 * cleared from inside its own origin: a WebView that is never shown loads a tiny local document under the server's
 * address (loadDataWithBaseURL: nothing is fetched, every request is refused) that clears it, and is then destroyed.
 * Main thread only.
 */
final class ServerPageData {
    /** The app's own pages (Capacitor's https://localhost): never cleared with a server page's data. */
    static final String APP_ORIGIN = "https://localhost";
    /** The web app's cookies: the app session (appsignin.py) and the browser sign-in, if someone typed the key in. */
    static final String[] COOKIES = { "chf_app", "chf_token" };

    private static final String WIPE =
        "<!doctype html><script>" +
        "try{localStorage.clear()}catch(e){}" +
        "try{sessionStorage.clear()}catch(e){}" +
        "var p=[];" +
        "try{if(indexedDB.databases)p.push(indexedDB.databases().then(function(d){return Promise.all(d.map(function(x){" +
        "return new Promise(function(r){var q=indexedDB.deleteDatabase(x.name);q.onsuccess=q.onerror=q.onblocked=r})}))}))}catch(e){}" +
        "try{if(self.caches)p.push(caches.keys().then(function(k){return Promise.all(k.map(function(n){return caches.delete(n)}))}))}catch(e){}" +
        "Promise.all(p).catch(function(){}).then(function(){document.title='cleared'});" +
        "</script>";

    private ServerPageData() {}

    static String origin(Uri u) {
        return u.getScheme() + "://" + u.getHost() + (u.getPort() == -1 ? "" : ":" + u.getPort());
    }

    @SuppressLint("SetJavaScriptEnabled")
    static void clear(Context context, String url) {
        String o = origin(Uri.parse(url));
        CookieManager cm = CookieManager.getInstance();
        for (String name : COOKIES) cm.setCookie(o + "/", name + "=; Max-Age=0; Path=/");
        cm.flush();
        if (APP_ORIGIN.equals(o)) return;
        WebStorage.getInstance().deleteOrigin(o);

        WebView w = new WebView(context.getApplicationContext());
        WebSettings ws = w.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setBlockNetworkLoads(true);
        Handler main = new Handler(Looper.getMainLooper());
        boolean[] gone = { false };
        Runnable end = () -> {
            if (gone[0]) return;
            gone[0] = true;
            w.stopLoading();
            w.destroy();
        };
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // never goes anywhere
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                // the local document itself (a data: address under the hood) loads; nothing else is fetched from the
                // server or anywhere
                if ("data".equals(request.getUrl().getScheme())) return null;
                return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", null, new ByteArrayInputStream(new byte[0]));
            }
        });
        w.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView view, String title) {
                if ("cleared".equals(title)) main.post(end);
            }
        });
        w.loadDataWithBaseURL(o + "/", WIPE, "text/html", "utf-8", null);
        main.postDelayed(end, 5000); // whatever happens, it doesn't linger
    }
}
