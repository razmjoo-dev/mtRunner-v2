package com.winlator.cmod;

import android.app.Activity;
import android.content.Context;

/** VR headsets are not a target of the MT5 build; every caller gets the flat-screen path. */
public final class XrActivity {
    private XrActivity() {}
    public static boolean isSupported() { return false; }
    public static boolean isEnabled(Context context) { return false; }
    public static void openIntent(Activity context, int containerId, String path) {}
}
