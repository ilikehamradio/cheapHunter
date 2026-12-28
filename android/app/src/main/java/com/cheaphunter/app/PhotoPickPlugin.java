package com.cheaphunter.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * Upload photos: the system's own picker for many photos at once, then each one's name, size and type.
 *
 * The general file picker plugin answers on the main thread and, for every picked photo, opens the file and reads
 * its picture size (which Upload never uses) besides half a dozen separate lookups. With a whole card of trail-camera
 * photos that held the app still for a long time with nothing on screen. Here each photo costs one lookup, the work
 * runs off the main thread, and the page hears how far it is ("progress": done of total) so it can show it.
 *
 * Photos shared from another app (SharedPhotos) are listed the same way with readShared, which also opens each one:
 * a share can hold photos that can't be read any more, or that lost their date.
 *
 * Nothing is read from the picked photos here and nothing leaves the phone: only the list the user picked is handed to the
 * page, which uploads it to their own server.
 */
@CapacitorPlugin(name = "PhotoPick")
public class PhotoPickPlugin extends Plugin {

    /** At most one progress event this often: enough to see it move, never a flood. */
    private static final long PROGRESS_EVERY_MS = 150;

    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        String[] types = types(call.getArray("types"));
        if (types.length == 1) i.setType(types[0]);
        else if (types.length > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types);
        try {
            startActivityForResult(call, i, "picked");
        } catch (Exception e) {
            call.reject("This phone has no app to pick files with.");
        }
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.reject("pickFiles canceled.");
            return;
        }
        final List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int n = 0; n < clip.getItemCount(); n++) {
                Uri u = clip.getItemAt(n).getUri();
                if (u != null) uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty()) {
            call.reject("pickFiles canceled.");
            return;
        }
        io.execute(() -> describe(call, uris));
    }

    /** Off the main thread: one lookup a photo, with progress for the page. */
    private void describe(PluginCall call, List<Uri> uris) {
        try {
            ContentResolver cr = getContext().getContentResolver();
            JSArray files = new JSArray();
            int total = uris.size();
            long last = 0;
            for (int n = 0; n < total; n++) {
                files.put(describeOne(cr, uris.get(n)));
                long now = SystemClock.elapsedRealtime();
                if (now - last >= PROGRESS_EVERY_MS || n + 1 == total) {
                    last = now;
                    JSObject p = new JSObject();
                    p.put("done", n + 1);
                    p.put("total", total);
                    notifyListeners("progress", p);
                }
            }
            JSObject ret = new JSObject();
            ret.put("files", files);
            call.resolve(ret);
        } catch (Exception | OutOfMemoryError e) {
            call.reject("Couldn't read the photos you picked.");
        }
    }

    /** Photos read side by side from a share, and how long one may take (a photo still in the cloud is fetched first). */
    private static final int SHARED_AT_ONCE = 4;
    private static final long SHARED_WAIT_S = 20;
    /** After this many that never answered, the rest aren't waited for as long. */
    private static final int SHARED_STUCK = 3;

    private final ExecutorService sharedIo = Executors.newSingleThreadExecutor();

    /** The photos of a share the page was told about ({id}): the same list pick() gives, and how many couldn't be read. */
    @PluginMethod
    public void readShared(PluginCall call) {
        final List<Uri> uris = SharedPhotos.claim(call.getInt("id", -1));
        if (uris == null) {
            call.reject("That share was opened already.");
            return;
        }
        sharedIo.execute(() -> describeShared(call, uris));
    }

    /** Off the main thread. A photo whose app never answers counts as one that can't be read: it never holds up the rest. */
    private void describeShared(PluginCall call, List<Uri> uris) {
        ExecutorService readers = Executors.newFixedThreadPool(SHARED_AT_ONCE);
        try {
            final ContentResolver cr = getContext().getContentResolver();
            List<Future<JSObject>> asked = new ArrayList<>();
            for (Uri u : uris) {
                asked.add(readers.submit(() -> {
                    JSObject f = describeOne(cr, u);
                    SharedPhotos.look(cr, u, f);
                    return f;
                }));
            }
            JSArray files = new JSArray();
            int unreadable = 0;
            int stuck = 0;
            long last = 0;
            for (int n = 0; n < asked.size(); n++) {
                try {
                    files.put(asked.get(n).get(stuck < SHARED_STUCK ? SHARED_WAIT_S : 1, TimeUnit.SECONDS));
                } catch (TimeoutException e) {
                    asked.get(n).cancel(true);
                    stuck++;
                    unreadable++;
                } catch (ExecutionException e) {
                    unreadable++;
                }
                long now = SystemClock.elapsedRealtime();
                if (now - last >= PROGRESS_EVERY_MS || n + 1 == asked.size()) {
                    last = now;
                    JSObject p = new JSObject();
                    p.put("done", n + 1);
                    p.put("total", asked.size());
                    notifyListeners("sharedProgress", p);
                }
            }
            JSObject ret = new JSObject();
            ret.put("files", files);
            ret.put("unreadable", unreadable);
            call.resolve(ret);
        } catch (Exception | OutOfMemoryError e) {
            call.reject("Couldn't read the photos you shared.");
        } finally {
            readers.shutdownNow();
        }
    }

    private JSObject describeOne(ContentResolver cr, Uri uri) {
        String name = null;
        long size = 0;
        try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int si = c.getColumnIndex(OpenableColumns.SIZE);
                if (ni >= 0) name = c.getString(ni);
                if (si >= 0 && !c.isNull(si)) size = c.getLong(si);
            }
        } catch (Exception e) {
            // a storage app that won't say: the name falls back to the address's last part, the size to 0
        }
        if (name == null || name.isEmpty()) name = uri.getLastPathSegment();
        String mime = null;
        try {
            mime = cr.getType(uri);
        } catch (Exception e) {
            // unknown type: the page goes by the file's name
        }
        JSObject f = new JSObject();
        f.put("name", name == null ? "" : name);
        f.put("size", size);
        if (mime != null) f.put("mimeType", mime);
        f.put("path", uri.toString());
        return f;
    }

    private static String[] types(JSArray a) {
        List<String> out = new ArrayList<>();
        if (a != null) {
            try {
                JSONArray j = new JSONArray(a.toString());
                for (int n = 0; n < j.length(); n++) {
                    String s = j.optString(n, "");
                    if (!s.isEmpty()) out.add(s);
                }
            } catch (JSONException e) {
                // no usable list: any file may be picked, and the page sorts out what isn't a photo
            }
        }
        return out.toArray(new String[0]);
    }
}
