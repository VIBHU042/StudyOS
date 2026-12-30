package com.studyos.app.blocker;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.provider.Settings;
import android.text.TextUtils;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Capacitor 6 Plugin exposing StudyOS Focus Blocker controls to the web UI.
 */
@CapacitorPlugin(name = "FocusBlocker")
public class FocusBlockerPlugin extends Plugin {

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        ret.put("accessibilityEnabled", isAccessibilityServiceEnabled(ctx));
        ret.put("active", FocusBlockerStore.isBlockingNow(ctx));
        ret.put("endsAt", FocusBlockerStore.getEndsAtMillis(ctx));
        ret.put("strictMode", FocusBlockerStore.isStrictMode(ctx));

        JSArray apps = new JSArray();
        for (String pkg : FocusBlockerStore.getBlockedPackages(ctx)) {
            apps.put(pkg);
        }
        ret.put("blockedApps", apps);

        JSArray sites = new JSArray();
        for (String dom : FocusBlockerStore.getBlockedDomains(ctx)) {
            sites.put(dom);
        }
        ret.put("blockedWebsites", sites);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Exception e) {
            call.reject("Could not open Accessibility Settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getInstalledApps(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            String selfPkg = ctx.getPackageName();

            Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
            mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = pm.queryIntentActivities(mainIntent, 0);

            Set<String> seen = new HashSet<>();
            List<JSObject> items = new ArrayList<>();
            for (ResolveInfo ri : resolved) {
                if (ri.activityInfo == null) continue;
                String pkg = ri.activityInfo.packageName;
                if (pkg == null || pkg.equals(selfPkg) || seen.contains(pkg)) continue;
                seen.add(pkg);

                CharSequence labelCs = ri.loadLabel(pm);
                String label = labelCs != null ? labelCs.toString().trim() : pkg;
                if (label.isEmpty()) label = pkg;

                JSObject obj = new JSObject();
                obj.put("name", label);
                obj.put("packageName", pkg);
                items.add(obj);
            }

            Collections.sort(items, Comparator.comparing(a -> a.getString("name", "").toLowerCase()));
            JSArray out = new JSArray();
            for (JSObject o : items) out.put(o);
            call.resolve(new JSObject().put("apps", out));
        } catch (Exception e) {
            call.reject("Could not load installed apps: " + e.getMessage());
        }
    }

    @PluginMethod
    public void syncConfig(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        boolean strictMode = Boolean.TRUE.equals(call.getBoolean("strictMode", false));
        long endsAtMillis = 0L;

        Object endsAtRaw = call.getData().opt("endsAt");
        if (endsAtRaw instanceof Number) {
            endsAtMillis = ((Number) endsAtRaw).longValue();
        } else if (endsAtRaw instanceof String) {
            String s = ((String) endsAtRaw).trim();
            if (!s.isEmpty()) {
                try {
                    endsAtMillis = Long.parseLong(s);
                } catch (NumberFormatException e) {
                    try {
                        endsAtMillis = java.time.Instant.parse(s).toEpochMilli();
                    } catch (Exception ignored) {
                        endsAtMillis = 0L;
                    }
                }
            }
        }

        Set<String> blockedApps = new HashSet<>();
        JSArray appsArr = call.getArray("blockedApps");
        if (appsArr != null) {
            for (int i = 0; i < appsArr.length(); i++) {
                try {
                    String pkg = appsArr.getString(i);
                    if (pkg != null && !pkg.trim().isEmpty()) blockedApps.add(pkg.trim());
                } catch (JSONException ignored) {}
            }
        }

        Set<String> blockedDomains = new HashSet<>();
        JSArray sitesArr = call.getArray("blockedWebsites");
        if (sitesArr != null) {
            for (int i = 0; i < sitesArr.length(); i++) {
                try {
                    String dom = sitesArr.getString(i);
                    if (dom != null && !dom.trim().isEmpty()) blockedDomains.add(dom.trim());
                } catch (JSONException ignored) {}
            }
        }

        FocusBlockerStore.saveConfig(getContext(), active, endsAtMillis, strictMode, blockedApps, blockedDomains);
        call.resolve(new JSObject()
                .put("ok", true)
                .put("active", FocusBlockerStore.isBlockingNow(getContext()))
                .put("endsAt", endsAtMillis));
    }

    private static boolean isAccessibilityServiceEnabled(Context ctx) {
        try {
            String enabled = Settings.Secure.getString(
                    ctx.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (TextUtils.isEmpty(enabled)) return false;
            ComponentName target = new ComponentName(ctx, FocusBlockerAccessibilityService.class);
            String flatFull = target.flattenToString();
            String flatShort = target.flattenToShortString();
            for (String part : enabled.split(":")) {
                if (part.equalsIgnoreCase(flatFull) || part.equalsIgnoreCase(flatShort)) {
                    return true;
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }
}
