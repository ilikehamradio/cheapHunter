package com.cheaphunter.app;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Parcelable;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayDeque;

/**
 * Locations and photos handed to Cheap Hunter by other apps:
 *  - a tapped geo: / map link (ACTION_VIEW),
 *  - text shared to it from the share sheet (ACTION_SEND),
 *  - photos shared to it from the share sheet (ACTION_SEND, ACTION_SEND_MULTIPLE; see SharedPhotos),
 *  - text selected anywhere, then "Cheap Hunter" in the selection menu (ACTION_PROCESS_TEXT).
 * They come in through IncomingActivity, which passes them on to MainActivity.
 * They wait here until the page takes them, each exactly once (`pending`); an "incoming" event only says there is one.
 * So a page that isn't ready yet (first start, the disclaimer still showing) misses none and opens none twice.
 *
 * Also opens links in OTHER apps (`openElsewhere`): Cheap Hunter now handles geo: itself, so the
 * "directions in your map app" button must not offer (or default to) Cheap Hunter.
 */
@CapacitorPlugin(name = "IncomingLocation")
public class IncomingLocationPlugin extends Plugin {

    /** Text longer than this has no place in it worth looking for. */
    private static final int MAX_TEXT = 20000;
    private static final int MAX_WAITING = 10;

    /** Kept for the whole app, not this screen: a share that arrives as the screen is rebuilt isn't lost. */
    private static final ArrayDeque<JSObject> WAITING = new ArrayDeque<>();

    @Override
    public void load() {
        // taken: not again when the activity is recreated, nor just below (the bridge passes this same intent to
        // handleOnNewIntent once every plugin is loaded)
        Intent first = getActivity().getIntent();
        if (arrived(first)) getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (arrived(intent)) notifyListeners("incoming", new JSObject(), true);
    }

    private boolean arrived(Intent intent) {
        JSObject data = null;
        try {
            data = read(intent);
        } catch (RuntimeException e) {
            // an intent another app made up that can't even be unpacked: nothing to open
        }
        if (data == null) return false;
        synchronized (WAITING) {
            while (WAITING.size() >= MAX_WAITING) WAITING.pollFirst();
            WAITING.addLast(data);
        }
        return true;
    }

    private JSObject read(Intent intent) {
        if (intent == null || intent.getAction() == null) return null;
        String text = null;
        switch (intent.getAction()) {
            case Intent.ACTION_VIEW:
                if (intent.getData() != null) text = intent.getData().toString();
                break;
            case Intent.ACTION_SEND:
            case Intent.ACTION_SEND_MULTIPLE: {
                CharSequence shared = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if (shared != null) text = shared.toString();
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                if (subject != null && text != null && !text.contains(subject)) text = subject + "\n" + text;
                // shared as pictures: the pictures count. Shared as text (with a preview picture, say): the text does
                String type = intent.getType();
                boolean pictures = Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()) || (type != null && type.startsWith("image/"));
                if (pictures || text == null || text.trim().isEmpty()) {
                    JSObject photos = SharedPhotos.take(getContext(), intent);
                    if (photos != null) return photos;
                }
                if (text == null) text = ""; // a share with nothing in it: the page says so
                break;
            }
            case Intent.ACTION_PROCESS_TEXT:
                CharSequence selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
                text = selected == null ? "" : selected.toString();
                break;
            default:
                return null;
        }
        if (text == null) return null;
        JSObject data = new JSObject();
        data.put("kind", "text");
        data.put("text", text.length() > MAX_TEXT ? text.substring(0, MAX_TEXT) : text);
        data.put("action", intent.getAction());
        return data;
    }

    /** The oldest share not taken yet, once; no `data` when there is none. */
    @PluginMethod
    public void pending(PluginCall call) {
        JSObject res = new JSObject();
        synchronized (WAITING) {
            JSObject next = WAITING.pollFirst();
            if (next != null) res.put("data", next);
        }
        call.resolve(res);
    }

    /** Open a link in the user's app for it, never in Cheap Hunter. */
    @PluginMethod
    public void openElsewhere(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("No url");
            return;
        }
        Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PackageManager pm = getContext().getPackageManager();
        String me = getContext().getPackageName();
        try {
            ResolveInfo def = pm.resolveActivity(view, PackageManager.MATCH_DEFAULT_ONLY);
            boolean defaultIsOther = def != null && def.activityInfo != null
                && !me.equals(def.activityInfo.packageName)
                && !"android".equals(def.activityInfo.packageName) // the "which app?" resolver itself
                && !def.activityInfo.name.contains("Resolver");
            if (defaultIsOther) {
                getActivity().startActivity(view);
            } else {
                // no default (or Cheap Hunter was picked as it): ask, without listing Cheap Hunter
                boolean others = false;
                for (ResolveInfo r : pm.queryIntentActivities(view, 0)) if (!me.equals(r.activityInfo.packageName)) others = true;
                if (!others) {
                    call.reject("No app found", "NO_APP");
                    return;
                }
                Intent chooser = Intent.createChooser(view, null);
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new Parcelable[] { new ComponentName(getContext(), IncomingActivity.class) });
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(chooser);
            }
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app found", "NO_APP");
        }
    }
}
