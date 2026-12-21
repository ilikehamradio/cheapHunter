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

/**
 * Locations handed to Cheap Hunter by other apps:
 *  - a tapped geo: / map link (ACTION_VIEW),
 *  - text shared to it from the share sheet (ACTION_SEND),
 *  - text selected anywhere, then "Cheap Hunter" in the selection menu (ACTION_PROCESS_TEXT).
 * The page asks for the one that launched the app (`pending`) and gets later ones as "incoming" events.
 *
 * Also opens links in OTHER apps (`openElsewhere`): Cheap Hunter now handles geo: itself, so the
 * "directions in your map app" button must not offer (or default to) Cheap Hunter.
 */
@CapacitorPlugin(name = "IncomingLocation")
public class IncomingLocationPlugin extends Plugin {

    private JSObject pending;

    @Override
    public void load() {
        pending = read(getActivity().getIntent());
        // handled: don't hand the same link over again when the activity is recreated
        if (pending != null) getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject data = read(intent);
        if (data == null) return;
        pending = data; // in case the page isn't listening yet
        notifyListeners("incoming", data, true);
    }

    private static JSObject read(Intent intent) {
        if (intent == null || intent.getAction() == null) return null;
        String text = null;
        switch (intent.getAction()) {
            case Intent.ACTION_VIEW:
                if (intent.getData() != null) text = intent.getData().toString();
                break;
            case Intent.ACTION_SEND:
                CharSequence shared = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if (shared != null) text = shared.toString();
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                if (subject != null && text != null && !text.contains(subject)) text = subject + "\n" + text;
                break;
            case Intent.ACTION_PROCESS_TEXT:
                CharSequence selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
                if (selected != null) text = selected.toString();
                break;
            default:
                return null;
        }
        if (text == null || text.trim().isEmpty()) return null;
        JSObject data = new JSObject();
        data.put("text", text);
        data.put("action", intent.getAction());
        return data;
    }

    /** The link/text that opened the app, once. */
    @PluginMethod
    public void pending(PluginCall call) {
        JSObject res = new JSObject();
        if (pending != null) res.put("data", pending);
        pending = null;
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
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new Parcelable[] { new ComponentName(getContext(), MainActivity.class) });
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(chooser);
            }
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app found", "NO_APP");
        }
    }
}
