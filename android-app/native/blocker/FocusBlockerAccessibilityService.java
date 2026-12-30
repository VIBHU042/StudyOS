package com.studyos.app.blocker;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Native AccessibilityService enforcing StudyOS Focus Blocker for:
 * 1) User-selected Android apps
 * 2) Blocked websites in major mobile browsers (Chrome, Brave, Edge, Samsung Internet, Firefox)
 */
public class FocusBlockerAccessibilityService extends AccessibilityService {
    private static final Set<String> NEVER_BLOCK = new HashSet<>(Arrays.asList(
            "com.studyos.app",
            "com.android.systemui",
            "com.android.settings",
            "com.google.android.packageinstaller"
    ));

    private static final Map<String, String[]> BROWSER_URL_BARS = new HashMap<>();
    static {
        BROWSER_URL_BARS.put("com.android.chrome", new String[]{"com.android.chrome:id/url_bar"});
        BROWSER_URL_BARS.put("com.chrome.beta", new String[]{"com.chrome.beta:id/url_bar"});
        BROWSER_URL_BARS.put("com.chrome.dev", new String[]{"com.chrome.dev:id/url_bar"});
        BROWSER_URL_BARS.put("com.brave.browser", new String[]{"com.brave.browser:id/url_bar"});
        BROWSER_URL_BARS.put("com.microsoft.emmx", new String[]{"com.microsoft.emmx:id/url_bar"});
        BROWSER_URL_BARS.put("com.sec.android.app.sbrowser", new String[]{"com.sec.android.app.sbrowser:id/location_bar_edit_text"});
        BROWSER_URL_BARS.put("org.mozilla.firefox", new String[]{
                "org.mozilla.firefox:id/mozac_browser_toolbar_url_view",
                "org.mozilla.firefox:id/url_bar_title"
        });
    }

    private long lastRedirectAtMs = 0L;
    private String lastLauncherPkg = null;

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        int type = event.getEventType();
        if (type != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
                && type != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
            return;
        }

        if (!FocusBlockerStore.isBlockingNow(this)) return;

        CharSequence pkgCs = event.getPackageName();
        if (pkgCs == null) return;
        String pkg = pkgCs.toString();

        if (NEVER_BLOCK.contains(pkg) || pkg.equals(getPackageName())) return;
        if (pkg.equals(getActiveLauncherPackage())) return;

        long now = System.currentTimeMillis();
        if (now - lastRedirectAtMs < 1200L) return;

        // 1) App blocking
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            Set<String> blockedApps = FocusBlockerStore.getBlockedPackages(this);
            if (blockedApps.contains(pkg)) {
                lastRedirectAtMs = now;
                showShield(resolveAppLabel(pkg), "app");
                return;
            }
        }

        // 2) Mobile browser website blocking
        String[] urlBarIds = BROWSER_URL_BARS.get(pkg);
        if (urlBarIds != null && !FocusBlockerStore.getBlockedDomains(this).isEmpty()) {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root != null) {
                try {
                    for (String viewId : urlBarIds) {
                        List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByViewId(viewId);
                        if (nodes == null) continue;
                        for (AccessibilityNodeInfo node : nodes) {
                            CharSequence urlText = node.getText();
                            if (urlText != null) {
                                String matched = FocusBlockerStore.matchBlockedDomain(this, urlText.toString());
                                if (matched != null) {
                                    lastRedirectAtMs = now;
                                    showShield(matched, "website");
                                    return;
                                }
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void showShield(String targetLabel, String blockType) {
        performGlobalAction(GLOBAL_ACTION_HOME);
        Intent shield = new Intent(this, FocusBlockActivity.class);
        shield.putExtra(FocusBlockActivity.EXTRA_TARGET_LABEL, targetLabel);
        shield.putExtra(FocusBlockActivity.EXTRA_BLOCK_TYPE, blockType);
        shield.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(shield);
    }

    private String resolveAppLabel(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(info);
            return label != null ? label.toString() : pkg;
        } catch (Exception e) {
            return pkg;
        }
    }

    private String getActiveLauncherPackage() {
        if (lastLauncherPkg != null) return lastLauncherPkg;
        try {
            Intent home = new Intent(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            ResolveInfo ri = getPackageManager().resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
            if (ri != null && ri.activityInfo != null) {
                lastLauncherPkg = ri.activityInfo.packageName;
            }
        } catch (Exception ignored) {}
        return lastLauncherPkg;
    }

    @Override
    public void onInterrupt() {
        // No-op
    }
}
