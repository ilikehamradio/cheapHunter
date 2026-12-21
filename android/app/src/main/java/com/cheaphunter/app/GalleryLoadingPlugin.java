package com.cheaphunter.app;

import android.app.Activity;
import android.app.Application;
import android.os.Bundle;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;

/**
 * Works around a race in io.ionic.libs:ioncamera-android (behind @capacitor/camera's chooseFromGallery): after a
 * photo is picked, the library shows a full-screen loading spinner (IONCAMRLoadingActivity) and closes it with a
 * broadcast once the photo is processed. When processing is quick (a small photo, such as a QR code screenshot)
 * the broadcast can come before the spinner listens for it, and the spinner then covers the app until Back is
 * pressed. Found on an emulator when pairing a forecast server from a QR code photo.
 *
 * src/lib/platform/gallery.ts calls dismiss() once chooseFromGallery has answered (photo, cancel or error): by then
 * the library is done with the photo, so a spinner still showing is a stuck one. Nothing else is touched.
 */
@CapacitorPlugin(name = "GalleryLoading")
public class GalleryLoadingPlugin extends Plugin {
    static final String LOADING_ACTIVITY = "io.ionic.libs.ioncameralib.view.IONCAMRLoadingActivity";

    private WeakReference<Activity> loading = new WeakReference<>(null);

    private final Application.ActivityLifecycleCallbacks watch = new Application.ActivityLifecycleCallbacks() {
        @Override
        public void onActivityCreated(Activity a, Bundle b) {
            if (LOADING_ACTIVITY.equals(a.getClass().getName())) loading = new WeakReference<>(a);
        }

        @Override
        public void onActivityDestroyed(Activity a) {
            if (loading.get() == a) loading = new WeakReference<>(null);
        }

        @Override public void onActivityStarted(Activity a) {}
        @Override public void onActivityResumed(Activity a) {}
        @Override public void onActivityPaused(Activity a) {}
        @Override public void onActivityStopped(Activity a) {}
        @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {}
    };

    @Override
    public void load() {
        getActivity().getApplication().registerActivityLifecycleCallbacks(watch);
    }

    @Override
    protected void handleOnDestroy() {
        getActivity().getApplication().unregisterActivityLifecycleCallbacks(watch);
    }

    @PluginMethod
    public void dismiss(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Activity a = loading.get();
            if (a != null && !a.isFinishing()) a.finish();
            call.resolve();
        });
    }
}
