package com.studyos.app.blocker;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Persistent SharedPreferences store for StudyOS Focus Blocker state.
 * Survives app backgrounding and process restarts.
 */
public final class FocusBlockerStore {
    private static final String PREFS_NAME = "studyos_focus_blocker";
    private static final String KEY_ACTIVE = "active";
    private static final String KEY_ENDS_AT = "endsAtMillis";
    private static final String KEY_STRICT = "strictMode";
    private static final String KEY_PACKAGES = "blockedPackages";
    private static final String KEY_DOMAINS = "blockedDomains";

    private FocusBlockerStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveConfig(
            Context context,
            boolean active,
            long endsAtMillis,
            boolean strictMode,
            Set<String> blockedPackages,
            Set<String> blockedDomains
    ) {
        Set<String> cleanPackages = new HashSet<>();
        if (blockedPackages != null) {
            for (String p : blockedPackages) {
                if (p != null) {
                    String trimmed = p.trim();
                    if (!trimmed.isEmpty() && !"com.studyos.app".equals(trimmed) && !"com.android.systemui".equals(trimmed)) {
                        cleanPackages.add(trimmed);
                    }
                }
            }
        }
        Set<String> cleanDomains = new HashSet<>();
        if (blockedDomains != null) {
            for (String d : blockedDomains) {
                String norm = normalizeDomain(d);
                if (!norm.isEmpty()) cleanDomains.add(norm);
            }
        }
        prefs(context).edit()
                .putBoolean(KEY_ACTIVE, active)
                .putLong(KEY_ENDS_AT, Math.max(0L, endsAtMillis))
                .putBoolean(KEY_STRICT, strictMode)
                .putStringSet(KEY_PACKAGES, cleanPackages)
                .putStringSet(KEY_DOMAINS, cleanDomains)
                .apply();
    }

    public static boolean isBlockingNow(Context context) {
        SharedPreferences p = prefs(context);
        boolean active = p.getBoolean(KEY_ACTIVE, false);
        if (!active) return false;
        long endsAt = p.getLong(KEY_ENDS_AT, 0L);
        if (endsAt > 0L && System.currentTimeMillis() >= endsAt) {
            p.edit().putBoolean(KEY_ACTIVE, false).apply();
            return false;
        }
        return true;
    }

    public static boolean isActiveFlag(Context context) {
        return prefs(context).getBoolean(KEY_ACTIVE, false);
    }

    public static long getEndsAtMillis(Context context) {
        return prefs(context).getLong(KEY_ENDS_AT, 0L);
    }

    public static boolean isStrictMode(Context context) {
        return prefs(context).getBoolean(KEY_STRICT, false);
    }

    public static Set<String> getBlockedPackages(Context context) {
        Set<String> stored = prefs(context).getStringSet(KEY_PACKAGES, Collections.emptySet());
        return stored == null ? new HashSet<>() : new HashSet<>(stored);
    }

    public static Set<String> getBlockedDomains(Context context) {
        Set<String> stored = prefs(context).getStringSet(KEY_DOMAINS, Collections.emptySet());
        return stored == null ? new HashSet<>() : new HashSet<>(stored);
    }

    public static String normalizeDomain(String raw) {
        if (raw == null) return "";
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if (s.isEmpty()) return "";
        int schemeIdx = s.indexOf("://");
        if (schemeIdx >= 0) s = s.substring(schemeIdx + 3);
        int slashIdx = s.indexOf('/');
        if (slashIdx >= 0) s = s.substring(0, slashIdx);
        int qIdx = s.indexOf('?');
        if (qIdx >= 0) s = s.substring(0, qIdx);
        int hIdx = s.indexOf('#');
        if (hIdx >= 0) s = s.substring(0, hIdx);
        int colonIdx = s.indexOf(':');
        if (colonIdx >= 0) s = s.substring(0, colonIdx);
        if (s.startsWith("www.")) s = s.substring(4);
        while (s.endsWith(".")) s = s.substring(0, s.length() - 1);
        return s;
    }

    public static String matchBlockedDomain(Context context, String rawUrl) {
        String host = normalizeDomain(rawUrl);
        if (host.isEmpty() || !host.contains(".")) return null;
        for (String blocked : getBlockedDomains(context)) {
            if (host.equals(blocked) || host.endsWith("." + blocked)) {
                return blocked;
            }
        }
        return null;
    }
}
