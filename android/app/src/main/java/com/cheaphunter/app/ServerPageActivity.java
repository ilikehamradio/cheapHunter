package com.cheaphunter.app;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * The forecast server's own web Settings, inside the app (ServerPagePlugin). Only the server's own address stays in
 * this screen: any other link opens in the browser. Plain system WebView, no JavaScript bridge to the app, no file
 * access. Leaving the screen clears the server's sign-in cookies; the app then ends the session on the server too.
 */
public class ServerPageActivity extends AppCompatActivity {
    static final String EXTRA_TITLE = "title";
    /** The web app's cookies: the app session (appsignin.py) and the browser sign-in, if someone typed the key in. */
    static final String[] COOKIES = { "chf_app", "chf_token" };

    private static String pendingUrl;
    private static String pendingCode;

    /** Hand over the address and one-time code, in memory only. The screen takes them once. */
    static synchronized void hand(String url, String code) {
        pendingUrl = url;
        pendingCode = code;
    }

    private static synchronized String[] take() {
        String[] out = pendingUrl == null || pendingCode == null ? null : new String[] { pendingUrl, pendingCode };
        pendingUrl = null;
        pendingCode = null;
        return out;
    }

    static boolean isWebAddress(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        return ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) && u.getHost() != null && !u.getHost().isEmpty();
    }

    static String origin(Uri u) {
        return u.getScheme() + "://" + u.getHost() + (u.getPort() == -1 ? "" : ":" + u.getPort());
    }

    static void clearCookies(String url) {
        CookieManager cm = CookieManager.getInstance();
        String o = origin(Uri.parse(url));
        for (String name : COOKIES) cm.setCookie(o + "/", name + "=; Max-Age=0; Path=/");
        cm.flush();
    }

    private WebView web;
    private String origin;
    private String pageUrl;
    private boolean cleared;
    private ValueCallback<Uri[]> filePick;
    private final ActivityResultLauncher<Intent> pickFiles = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(),
        r -> {
            if (filePick != null) filePick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.getResultCode(), r.getData()));
            filePick = null;
        }
    );

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String[] got = take();
        if (got == null) {
            // reopened without a fresh code (e.g. after Android closed the app): start again from the app
            setResult(RESULT_CANCELED);
            finish();
            return;
        }
        pageUrl = got[0];
        origin = origin(Uri.parse(pageUrl));

        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int bg = dark ? Color.parseColor("#121512") : Color.parseColor("#f4f3ef");
        int ink = dark ? Color.parseColor("#e5e8e2") : Color.parseColor("#1d211c");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(bg);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(16), dp(4), dp(4), dp(4));
        TextView title = new TextView(this);
        String t = getIntent().getStringExtra(EXTRA_TITLE);
        title.setText(t == null ? "Server settings" : t);
        title.setTextColor(ink);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        bar.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button done = new Button(this);
        done.setText("Done");
        done.setAllCaps(false);
        done.setContentDescription("Close server settings");
        done.setOnClickListener(v -> finish());
        bar.addView(done, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        View line = new View(this);
        line.setBackgroundColor(dark ? Color.parseColor("#2a302a") : Color.parseColor("#dcdad2"));
        root.addView(line, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(1) / 2)));

        // same process as MainActivity, so this is normally set already; again in case Android restarted the app here
        WebViewAutofillBlock.apply();
        web = new WebView(this);
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
        // dark status and navigation bar icons on the light bar (and the other way round)
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), root);
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets b = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setGeolocationEnabled(false);
        ws.setSupportMultipleWindows(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebViewClient(new WebViewClient() {
            private boolean first = true;

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (isWebAddress(u.toString()) && origin.equals(origin(u))) return false;
                openOutside(u);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (first) {
                    first = false;
                    view.clearHistory(); // Back never returns to the sign-in POST
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePick != null) filePick.onReceiveValue(null);
                filePick = callback;
                try {
                    pickFiles.launch(params.createIntent());
                } catch (ActivityNotFoundException e) {
                    filePick = null;
                    return false;
                }
                return true;
            }
        });
        web.setDownloadListener((url, ua, disposition, mime, length) ->
            Toast.makeText(this, "Downloads don't work here. Open the server's Settings in a browser to save a file.", Toast.LENGTH_LONG).show()
        );

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (web.canGoBack()) web.goBack();
                else finish();
            }
        });

        byte[] body = ("code=" + URLEncoder.encode(got[1], StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
        got[1] = null;
        web.postUrl(pageUrl, body);
    }

    private void openOutside(Uri u) {
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme()) && !"mailto".equals(u.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            // no browser: nothing to do
        }
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void clearOnce() {
        if (cleared || pageUrl == null) return;
        cleared = true;
        clearCookies(pageUrl);
    }

    @Override
    public void finish() {
        clearOnce();
        setResult(RESULT_OK);
        super.finish();
    }

    @Override
    protected void onDestroy() {
        clearOnce();
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
