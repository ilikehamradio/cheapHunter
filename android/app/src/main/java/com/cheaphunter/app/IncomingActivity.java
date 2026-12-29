package com.cheaphunter.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.os.Bundle;

/**
 * The door for what other apps hand over (map links, shared text and photos, selected text): shows nothing, passes it
 * on to MainActivity in Cheap Hunter's own task, and is gone.
 *
 * Why not MainActivity itself: an app that shares "for a result" (many trail-camera apps, and every text selection
 * menu) gets the screen it opens put inside its own task, whatever launchMode says. Cheap Hunter then sat on top of
 * that app, under that app's name in the recent apps, and the app under it couldn't be reached.
 */
public class IncomingActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent from = getIntent();
        if (savedInstanceState == null && from != null) pass(from);
        finish(); // Theme.NoDisplay: must be before onResume
    }

    private void pass(Intent from) {
        try {
            Intent to = forMain(from);
            // the right to read the photos goes along, for as long as MainActivity is open
            to.addFlags(from.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(to);
        } catch (RuntimeException e) {
            // photos this app was given no right to read (so it can't pass that on), or extras that can't be unpacked:
            // without the right, and the page says which photos couldn't be read
            try {
                Intent to = forMain(from);
                to.setClipData(ClipData.newPlainText("", "")); // else Android makes one from the photos, asking again
                startActivity(to);
            } catch (RuntimeException e2) {
                // nothing that can be opened
            }
        }
    }

    /** The same intent, only ever to MainActivity, with none of the sender's flags. */
    private Intent forMain(Intent from) {
        Intent to = new Intent(from);
        to.setSelector(null);
        to.setClass(this, MainActivity.class);
        to.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return to;
    }
}
