package com.cheaphunter.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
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
import android.webkit.GeolocationPermissions;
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
import androidx.core.content.ContextCompat;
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
 * access. "Use my location" on the page works: the server's own page (never another site) may ask for this phone's
 * position once the user says yes in a dialog, and Android's own location permission is asked for if needed; the
 * answer is kept for this screen only. The position goes only to the user's own server, as in a browser. Leaving the screen clears the server's sign-in cookies and the page's own saved data (its web storage: last
 * camera, selection, theme); the app then ends the session on the server too.
 */
public class ServerPageActivity extends AppCompatActivity {
    static final String EXTRA_TITLE = "title";
    private static String pendingUrl;
    private static String pendingCode;
    private static String pendingSection;

    /** Hand over the address, one-time code and the Settings section to open, in memory only. The screen takes them once. */
    static synchronized void hand(String url, String code, String section) {
        pendingUrl = url;
        pendingCode = code;
        pendingSection = section == null ? "" : section;
    }

    private static synchronized String[] take() {
        String[] out = pendingUrl == null || pendingCode == null ? null : new String[] { pendingUrl, pendingCode, pendingSection };
        pendingUrl = null;
        pendingCode = null;
        pendingSection = null;
        return out;
    }

    static boolean isWebAddress(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        return ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) && u.getHost() != null && !u.getHost().isEmpty();
    }

    static String origin(Uri u) {
        return ServerPageData.origin(u);
    }

    private WebView web;
    private String origin;
    private String pageUrl;
    private boolean cleared;
    private ValueCallback<Uri[]> filePick;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    /** The "Use this phone's location?" question while it is on screen (taken down when the page withdraws its request). */
    private AlertDialog geoDialog;
    private final ActivityResultLauncher<String[]> askLocation = registerForActivityResult(
        new ActivityResultContracts.RequestMultiplePermissions(),
        granted -> answerGeo(hasLocation())
    );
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
        ws.setGeolocationEnabled(true); // only the server's own page, only after a yes (onGeolocationPermissionsShowPrompt)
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
            public void onGeolocationPermissionsShowPrompt(String o, GeolocationPermissions.Callback callback) {
                // another site never gets it (only the server's own address is shown here anyway)
                if (o == null || !isWebAddress(o) || !origin.equals(origin(Uri.parse(o)))) {
                    callback.invoke(o, false, false);
                    return;
                }
                askGeo(o, callback);
            }

            @Override
            public void onGeolocationPermissionsHidePrompt() {
                answerGeo(false);
            }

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

        String form = "code=" + URLEncoder.encode(got[1], StandardCharsets.UTF_8);
        if (got[2] != null && !got[2].isEmpty()) form += "&section=" + URLEncoder.encode(got[2], StandardCharsets.UTF_8);
        byte[] body = form.getBytes(StandardCharsets.UTF_8);
        got[1] = null;
        web.postUrl(pageUrl, body);
    }

    private boolean hasLocation() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Ask first ("Use my location" was tapped on the server's page), then Android's permission if the app has none. */
    private void askGeo(String o, GeolocationPermissions.Callback callback) {
        answerGeo(false); // an older question still open: no
        geoOrigin = o;
        geoCallback = callback;
        geoDialog = new AlertDialog.Builder(this)
            .setTitle("Use this phone's location?")
            .setMessage("Your server's settings page asks for this phone's location, to fill in where your cameras are. It goes only to your own server.")
            .setPositiveButton("Allow", (d, w) -> {
                if (hasLocation()) answerGeo(true);
                else askLocation.launch(new String[] { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION });
            })
            .setNegativeButton("Not now", (d, w) -> answerGeo(false))
            .setOnCancelListener(d -> answerGeo(false))
            .show();
    }

    /** Answer the page once; never remembered past this screen (retain = false). */
    private void answerGeo(boolean allow) {
        // the question goes with its request: if the page withdrew it (onGeolocationPermissionsHidePrompt) the
        // question is taken down too, so there is never an Allow left on screen that does nothing
        AlertDialog shown = geoDialog;
        geoDialog = null;
        if (shown != null && shown.isShowing()) shown.dismiss();
        if (geoCallback == null) return;
        GeolocationPermissions.Callback cb = geoCallback;
        String o = geoOrigin;
        geoCallback = null;
        geoOrigin = null;
        cb.invoke(o, allow, false);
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
        if (web != null) web.loadUrl("about:blank"); // the page is left first, so it saves nothing after the wipe
        ServerPageData.clear(this, pageUrl); // cookies and the page's saved data (ServerPageData)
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
        answerGeo(false); // a location question still open goes with the screen
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
