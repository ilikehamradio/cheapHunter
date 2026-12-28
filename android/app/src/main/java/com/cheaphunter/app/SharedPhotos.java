package com.cheaphunter.app;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import android.content.res.AssetFileDescriptor;
import android.media.ExifInterface;
import android.net.Uri;
import com.getcapacitor.JSObject;
import java.io.BufferedInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Photos other apps share to Cheap Hunter (the share sheet: ACTION_SEND and ACTION_SEND_MULTIPLE).
 *
 * What another app sends isn't trusted. Only content: addresses are taken, never a file path, and never this app's own
 * files (an app could otherwise have Cheap Hunter send its private files as "photos"). The page is told how many came,
 * and asks for them once (PhotoPickPlugin.readShared); the addresses wait here until then, so the page can't be made
 * to read any other address.
 *
 * No photo is copied: each is read from the app that shared it when it's uploaded, like the ones picked in Files, so
 * nothing is left behind and a full phone doesn't matter. Android lets the app read them until it is closed.
 */
final class SharedPhotos {

    /** At most this many in one share: a season's card goes through Choose photos (and Android itself stops a few thousand). */
    static final int MAX = 2000;
    private static final int MAX_ADDRESS = 4000;
    private static final int MAX_NAME = 120;
    /** Shares waiting for the page: more than this many and the oldest is let go. */
    private static final int MAX_WAITING = 10;

    private static final Map<Integer, List<Uri>> WAITING = new LinkedHashMap<>();
    private static int nextId = 1;

    private SharedPhotos() {}

    /** What the share holds, for the page: how many photos (`id` to ask for them), how many it can't take. Null: no files in it. */
    static JSObject take(Context ctx, Intent intent) {
        List<Uri> all = streams(intent);
        if (all.isEmpty()) return null;
        Set<Uri> ok = new LinkedHashSet<>(); // the same photo twice in one share is one photo
        int refused = 0;
        Set<String> own = ownAuthorities(ctx);
        for (Uri u : all) {
            if (allowed(u, ctx.getPackageName(), own)) ok.add(u);
            else refused++;
        }
        JSObject o = new JSObject();
        o.put("kind", "photos");
        o.put("refused", refused);
        if (ok.size() > MAX) {
            o.put("count", 0);
            o.put("tooMany", ok.size());
            o.put("max", MAX);
            return o;
        }
        o.put("count", ok.size());
        if (!ok.isEmpty()) o.put("id", keep(new ArrayList<>(ok)));
        return o;
    }

    private static synchronized int keep(List<Uri> uris) {
        while (WAITING.size() >= MAX_WAITING) WAITING.remove(WAITING.keySet().iterator().next());
        int id = nextId++;
        WAITING.put(id, uris);
        return id;
    }

    /** The photos of share `id`, once: a second ask gets null. */
    static synchronized List<Uri> claim(int id) {
        return WAITING.remove(id);
    }

    private static List<Uri> streams(Intent intent) {
        List<Uri> out = new ArrayList<>();
        try {
            // read as plain objects: a share holding something else than addresses is left out, not a crash
            if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                ArrayList<?> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) for (Object o : list) if (o instanceof Uri) out.add((Uri) o);
            } else {
                Object one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (one instanceof Uri) out.add((Uri) one);
            }
        } catch (RuntimeException e) {
            // extras this app can't unpack: treated as none
        }
        if (!out.isEmpty()) return out;
        ClipData clip = intent.getClipData();
        for (int n = 0; clip != null && n < clip.getItemCount(); n++) {
            Uri u = clip.getItemAt(n).getUri();
            if (u != null) out.add(u);
        }
        return out;
    }

    /** Only another app's content: address. "10@media" (a work profile's) is authority "media". */
    static boolean allowed(Uri u, String pkg, Set<String> own) {
        if (u == null || !ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) return false;
        String a = u.getAuthority();
        if (a == null || u.toString().length() > MAX_ADDRESS) return false;
        a = a.substring(a.lastIndexOf('@') + 1);
        return !a.isEmpty() && !a.equals(pkg) && !a.startsWith(pkg + ".") && !own.contains(a);
    }

    private static Set<String> ownAuthorities(Context ctx) {
        Set<String> out = new LinkedHashSet<>();
        try {
            PackageInfo me = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), PackageManager.GET_PROVIDERS);
            if (me.providers != null) {
                for (ProviderInfo p : me.providers) if (p.authority != null) for (String a : p.authority.split(";")) out.add(a);
            }
        } catch (PackageManager.NameNotFoundException | RuntimeException e) {
            // the package name check in allowed() still holds
        }
        return out;
    }

    /**
     * Opens the photo (its beginning only) to see that it can be read, what it is, how big it is, and whether it says
     * when it was taken: the server won't save a photo without a date, and some apps take it out when they share.
     * Throws when the photo can't be read. Off the main thread only.
     */
    static void look(ContentResolver cr, Uri uri, JSObject f) throws Exception {
        f.put("name", plainName(f.optString("name", "")));
        try (AssetFileDescriptor afd = cr.openAssetFileDescriptor(uri, "r")) {
            if (afd == null) throw new java.io.FileNotFoundException();
            if (f.optLong("size", 0) <= 0 && afd.getLength() > 0) f.put("size", afd.getLength());
            try (InputStream in = new BufferedInputStream(afd.createInputStream(), 64 * 1024)) {
                in.mark(16);
                int a = in.read();
                if (a < 0) throw new java.io.EOFException(); // an empty file
                boolean jpeg = a == 0xff && in.read() == 0xd8;
                in.reset();
                if (!jpeg) return;
                f.put("mimeType", "image/jpeg"); // by its content: some apps say only "image/*", or give no name
                try {
                    ExifInterface exif = new ExifInterface(in);
                    if (!isDate(exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL)) && !isDate(exif.getAttribute(ExifInterface.TAG_DATETIME))) f.put("noDate", true);
                } catch (Exception | OutOfMemoryError e) {
                    // can't tell: nothing is said about the date, and the server decides
                }
            }
        }
    }

    /** The two dates the server reads, written the way it reads them. */
    static boolean isDate(String s) {
        return s != null && s.trim().matches("(19|20)\\d\\d:(0[1-9]|1[0-2]):(0[1-9]|[12]\\d|3[01]) ([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d.*");
    }

    /** The other app's file name as words to show and send, never a path: no folders, no control characters, not too long. */
    static String plainName(String s) {
        String n = s == null ? "" : s.substring(Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')) + 1).replaceAll("[\\p{Cntrl}\\p{Cf}]", "").trim();
        if (n.length() > MAX_NAME) {
            int dot = n.lastIndexOf('.');
            String end = dot > 0 && n.length() - dot <= 6 ? n.substring(dot) : "";
            n = n.substring(0, MAX_NAME - end.length()) + end;
        }
        return n.isEmpty() ? "photo.jpg" : n;
    }
}
