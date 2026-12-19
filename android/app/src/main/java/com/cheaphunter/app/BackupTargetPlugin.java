package com.cheaphunter.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Automatic backups: one file the user creates once with the system file picker (phone storage,
 * or any storage app that shows up there: Proton Drive, Google Drive, Dropbox, Tresorit...), which
 * the app then overwrites. Nothing but that one file is reachable.
 */
@CapacitorPlugin(name = "BackupTarget")
public class BackupTargetPlugin extends Plugin {

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private static final int RW = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(call.getString("mime", "application/octet-stream"));
        i.putExtra(Intent.EXTRA_TITLE, call.getString("name", "cheap-hunter-backup.zip"));
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled");
            return;
        }
        Uri uri = data.getData();
        boolean persistent = true;
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, RW);
        } catch (SecurityException e) {
            persistent = false; // this storage app only allows writing while the app runs this time
        }
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ret.put("name", displayName(uri));
        ret.put("persistent", persistent);
        call.resolve(ret);
    }

    /** Replace the picked file's contents with an app file (absolute file:// URI or path). */
    @PluginMethod
    public void write(PluginCall call) {
        String target = call.getString("uri");
        String from = call.getString("path");
        if (target == null || from == null) {
            call.reject("uri and path are required");
            return;
        }
        io.execute(() -> {
            try {
                File src = new File(from.startsWith("file:") ? Uri.parse(from).getPath() : from);
                copy(src, Uri.parse(target));
                JSObject ret = new JSObject();
                ret.put("bytes", src.length());
                call.resolve(ret);
            } catch (SecurityException e) {
                call.reject("Cheap Hunter can no longer write to the backup file. Choose it again.", "PERMISSION");
            } catch (FileNotFoundException e) {
                call.reject("The backup file was moved or deleted, or the storage app is unavailable. Choose it again.", "MISSING");
            } catch (Exception e) {
                call.reject("Could not write the backup: " + e.getMessage(), "IO");
            }
        });
    }

    /** Is the file still writable after a restart (permission kept)? */
    @PluginMethod
    public void check(PluginCall call) {
        String target = call.getString("uri", "");
        boolean ok = false;
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().toString().equals(target) && p.isWritePermission()) ok = true;
        }
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    /** Stop using a file (forget the permission). */
    @PluginMethod
    public void release(PluginCall call) {
        try {
            getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(call.getString("uri", "")), RW);
        } catch (Exception ignored) {
            // not held
        }
        call.resolve();
    }

    /**
     * The old contents must go entirely: a longer old file would leave its tail behind and break the
     * zip / encrypted file. "wt" truncates on most providers; otherwise truncate by hand.
     */
    private void copy(File src, Uri uri) throws IOException {
        ContentResolver cr = getContext().getContentResolver();
        try (InputStream in = new FileInputStream(src); OutputStream out = cr.openOutputStream(uri, "wt")) {
            if (out == null) throw new FileNotFoundException();
            pipe(in, out);
            return;
        } catch (IllegalArgumentException | UnsupportedOperationException e) {
            // "wt" not supported by this provider
        }
        try (InputStream in = new FileInputStream(src); ParcelFileDescriptor pfd = cr.openFileDescriptor(uri, "rw")) {
            if (pfd == null) throw new FileNotFoundException();
            try (FileOutputStream out = new FileOutputStream(pfd.getFileDescriptor())) {
                out.getChannel().truncate(0);
                pipe(in, out);
                out.getChannel().truncate(src.length());
            }
        }
    }

    private static void pipe(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        out.flush();
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
            // provider without names
        }
        return uri.getLastPathSegment();
    }
}
