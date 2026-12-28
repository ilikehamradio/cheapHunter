package com.cheaphunter.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

/**
 * Save and Share in the Gallery: photos the owner picked, straight from their own forecast server to this phone's storage,
 * a piece at a time (never a whole photo in memory).
 *
 * save: the original file, into Pictures/Cheap Hunter, where the phone's gallery shows it. Android 10 and newer let an
 * app add its own pictures with no permission; older ones would need the whole-storage permission, so there the user
 * picks a folder instead (ready). One saved before (the same name and size) isn't saved twice.
 * copy: a copy in the app's private storage, for the share sheet; sweep removes them again.
 *
 * The page checks the address (https, or http the user agreed to) before each call. Redirects are never followed: the
 * key goes to that address only.
 */
@CapacitorPlugin(name = "PhotoOut")
public class PhotoOutPlugin extends Plugin {

    private static final String FOLDER = Environment.DIRECTORY_PICTURES + "/Cheap Hunter/";
    /** Always left free, so the phone itself keeps working. */
    private static final long KEEP_FREE = 50L * 1000 * 1000;

    private final ExecutorService io = Executors.newFixedThreadPool(2);
    private final Set<HttpURLConnection> open = ConcurrentHashMap.newKeySet();
    /** Goes up with every stop: work begun before it ends. */
    private final AtomicInteger stops = new AtomicInteger();

    /** An answer with a reason the page can act on. */
    private static final class Refused extends Exception {
        final String code;
        final JSObject data;

        Refused(String code, String message, JSObject data) {
            super(message);
            this.code = code;
            this.data = data;
        }
    }

    private interface Work {
        JSObject run(int began) throws Exception;
    }

    private void inBackground(PluginCall call, Work work) {
        int began = stops.get();
        io.execute(() -> {
            try {
                call.resolve(work.run(began));
            } catch (Exception e) {
                if (stops.get() != began) call.reject("canceled", "CANCELED");
                else if (e instanceof Refused) call.reject(e.getMessage(), ((Refused) e).code, ((Refused) e).data);
                else call.reject("The connection to the server was lost: " + e.getMessage(), "NET");
            }
        });
    }

    // ------------------------------------------------------------ where photos go

    @PluginMethod
    public void ready(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            call.resolve(new JSObject());
            return;
        }
        startActivityForResult(call, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("canceled", "CANCELED");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("folder", data.getData().toString());
        call.resolve(ret);
    }

    @PluginMethod
    public void space(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("free", free());
        call.resolve(ret);
    }

    private static long free() {
        return new StatFs(Environment.getExternalStorageDirectory().getPath()).getAvailableBytes();
    }

    private static void room(long size) throws Refused {
        if (free() < Math.max(0, size) + KEEP_FREE) throw new Refused("FULL", "this phone’s storage is full", null);
    }

    // ------------------------------------------------------------ from the server

    private HttpURLConnection ask(PluginCall call, int began) throws Exception {
        URL url = new URL(call.getString("url", ""));
        if (!"https".equals(url.getProtocol()) && !"http".equals(url.getProtocol())) throw new Refused("IO", "that isn’t a web address", null);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(20000);
        c.setReadTimeout(120000);
        c.setUseCaches(false);
        // the size as it is on the server, not of a compressed answer
        c.setRequestProperty("Accept-Encoding", "identity");
        JSObject headers = call.getObject("headers", new JSObject());
        for (Iterator<String> k = headers.keys(); k.hasNext(); ) {
            String name = k.next();
            c.setRequestProperty(name, headers.getString(name));
        }
        open.add(c);
        if (stops.get() != began) throw new IOException("stopped");
        int status = c.getResponseCode();
        if (status != 200) {
            JSObject data = new JSObject();
            data.put("status", status);
            data.put("detail", detail(c));
            throw new Refused("HTTP", "HTTP " + status, data);
        }
        String type = c.getContentType();
        // a public Wi-Fi's sign-in page, not a photo
        if (type == null || !type.startsWith("image/")) throw new IOException("not a picture");
        return c;
    }

    /** The server's own words for what went wrong ({"detail": "..."}). */
    private static String detail(HttpURLConnection c) {
        try (InputStream in = c.getErrorStream()) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while (out.size() < 16384 && (n = in.read(buf)) > 0) out.write(buf, 0, n);
            Object said = new JSONObject(out.toString("UTF-8")).opt("detail");
            return said instanceof String ? (String) said : null;
        } catch (Exception e) {
            return null;
        }
    }

    private void done(HttpURLConnection c) {
        if (c == null) return;
        c.disconnect();
        open.remove(c);
    }

    private static String type(HttpURLConnection c) {
        return c.getContentType().split(";")[0].trim();
    }

    /** Every byte, or an error: a photo cut short is never kept. */
    private void pipe(HttpURLConnection c, OutputStream out, int began) throws Exception {
        long size = c.getContentLengthLong(), got = 0;
        byte[] buf = new byte[64 * 1024];
        int n;
        try (InputStream in = c.getInputStream()) {
            while ((n = in.read(buf)) > 0) {
                if (stops.get() != began) throw new IOException("stopped");
                try {
                    out.write(buf, 0, n);
                } catch (IOException e) {
                    room(0);
                    throw new Refused("IO", "this phone couldn’t write the photo", null);
                }
                got += n;
            }
        }
        out.flush();
        if (got == 0 || (size >= 0 && got != size)) throw new IOException("the photo came cut short");
    }

    // ------------------------------------------------------------ save

    @PluginMethod
    public void save(PluginCall call) {
        String name = safe(call.getString("name"));
        boolean modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        String picked = call.getString("folder");
        if (!modern && picked == null) {
            call.reject("no folder was picked", "IO");
            return;
        }
        Uri folder = modern ? null : Uri.parse(picked);
        inBackground(call, (began) -> {
            HttpURLConnection c = null;
            try {
                c = ask(call, began);
                long size = c.getContentLengthLong();
                JSObject ret = new JSObject();
                if (modern ? inPhotos(name, size) : inFolder(folder, name, size)) {
                    ret.put("already", true);
                    return ret;
                }
                room(size);
                if (modern) toPhotos(c, name, began);
                else toFolder(c, folder, name, began);
                return ret;
            } finally {
                done(c);
            }
        });
    }

    /** Only the app's own pictures can be seen here (it has no permission to read others). */
    private boolean inPhotos(String name, long size) {
        if (size <= 0 || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
        ContentResolver cr = getContext().getContentResolver();
        Uri all = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        String where = MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.SIZE + "=?";
        try (Cursor q = cr.query(all, new String[] { MediaStore.MediaColumns._ID }, where, new String[] { name, FOLDER, Long.toString(size) }, null)) {
            if (q == null || !q.moveToFirst()) return false;
            // the file may have been removed behind the phone's list
            try (InputStream in = cr.openInputStream(ContentUris.withAppendedId(all, q.getLong(0)))) {
                return in != null;
            }
        } catch (Exception e) {
            return false;
        }
    }

    private void toPhotos(HttpURLConnection c, String name, int began) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        ContentResolver cr = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, type(c));
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, FOLDER);
        // no other app sees it until all of it is there
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = cr.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
        if (uri == null) throw new Refused("IO", "this phone couldn’t make a place for the photo", null);
        boolean whole = false;
        try {
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new Refused("IO", "this phone couldn’t write the photo", null);
                pipe(c, out, began);
            }
            ContentValues ok = new ContentValues();
            ok.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, ok, null, null);
            whole = true;
        } finally {
            if (!whole) cr.delete(uri, null, null);
        }
    }

    private boolean inFolder(Uri tree, String name, long size) {
        if (size <= 0) return false;
        Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] cols = { DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE };
        try (Cursor q = getContext().getContentResolver().query(list, cols, null, null, null)) {
            while (q != null && q.moveToNext()) if (name.equals(q.getString(0)) && q.getLong(1) == size) return true;
        } catch (Exception e) {
            // this storage doesn't list its files: saved again
        }
        return false;
    }

    private void toFolder(HttpURLConnection c, Uri tree, String name, int began) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        Uri uri = DocumentsContract.createDocument(cr, dir, type(c), name);
        if (uri == null) throw new Refused("IO", "that folder can’t take photos", null);
        boolean whole = false;
        try {
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new Refused("IO", "that folder can’t take photos", null);
                pipe(c, out, began);
            }
            whole = true;
        } finally {
            if (!whole) DocumentsContract.deleteDocument(cr, uri);
        }
    }

    // ------------------------------------------------------------ share

    private File shareDir() {
        return new File(getContext().getFilesDir(), "share/gallery");
    }

    /** A plain file name: nothing that could lead to another folder. */
    private static String safe(String name) {
        String s = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "_").replaceAll("^\\.+", "");
        return s.isEmpty() ? "photo.jpg" : s;
    }

    @PluginMethod
    public void copy(PluginCall call) {
        File to = new File(new File(shareDir(), safe(call.getString("batch"))), safe(call.getString("name")));
        inBackground(call, (began) -> {
            HttpURLConnection c = null;
            boolean whole = false;
            try {
                c = ask(call, began);
                room(c.getContentLengthLong());
                File dir = to.getParentFile();
                dir.mkdirs();
                if (!dir.isDirectory()) throw new Refused("IO", "this phone couldn’t write the photo", null);
                try (OutputStream out = new FileOutputStream(to)) {
                    pipe(c, out, began);
                }
                whole = true;
                JSObject ret = new JSObject();
                ret.put("uri", Uri.fromFile(to).toString());
                return ret;
            } finally {
                done(c);
                if (!whole) to.delete();
            }
        });
    }

    /**
     * All of them in one share sheet, as pictures. (The Share plugin sends several files as "any kind", and some apps,
     * text messages among them, then leave the photos out.)
     */
    @PluginMethod
    public void share(PluginCall call) {
        ArrayList<Uri> uris = new ArrayList<>();
        try {
            for (Object u : call.getArray("uris", new JSArray()).toList()) {
                File f = new File(Uri.parse(String.valueOf(u)).getPath()).getCanonicalFile();
                // only the copies made for sharing
                if (!f.getPath().startsWith(shareDir().getCanonicalPath() + "/") || !f.isFile()) throw new IOException();
                uris.add(FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f));
            }
        } catch (Exception e) {
            uris.clear();
        }
        if (uris.isEmpty()) {
            call.reject("the copies for sharing are gone. Share them again", "IO");
            return;
        }
        Intent send = new Intent(uris.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND).setType("image/*");
        if (uris.size() > 1) send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        else send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        // the app picked may read these photos, and nothing else
        ClipData clip = ClipData.newRawUri("", uris.get(0));
        for (Uri u : uris.subList(1, uris.size())) clip.addItem(new ClipData.Item(u));
        send.setClipData(clip);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, Intent.createChooser(send, call.getString("title")), "sheetClosed");
    }

    /** Android doesn't say whether anything was sent. */
    @ActivityCallback
    private void sheetClosed(PluginCall call, ActivityResult result) {
        if (call != null) call.resolve();
    }

    /** Ends what's being saved or copied now; a photo half done is removed. */
    @PluginMethod
    public void stop(PluginCall call) {
        stops.incrementAndGet();
        // off the main thread: closing a connection can touch the network
        new Thread(() -> {
            for (HttpURLConnection c : open) c.disconnect();
            call.resolve();
        }).start();
    }

    /** Removes the share copies older than this (each share has its own folder). */
    @PluginMethod
    public void sweep(PluginCall call) {
        long before = System.currentTimeMillis() - Math.max(0, call.getInt("olderThanMs", 3600000));
        io.execute(() -> {
            File[] batches = shareDir().listFiles();
            if (batches != null) {
                for (File b : batches) {
                    if (b.lastModified() > before) continue;
                    File[] files = b.listFiles();
                    if (files != null) for (File f : files) f.delete();
                    b.delete();
                }
            }
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        stops.incrementAndGet();
        io.shutdown();
    }
}
