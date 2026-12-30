// Idempotent build-time injector: installs StudyOS native Java Focus Blocker into Capacitor's generated Android project.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ACCESSIBILITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagReportViewIds|flagRetrieveInteractiveWindows"
    android:canRetrieveWindowContent="true"
    android:description="@string/focus_blocker_service_description"
    android:notificationTimeout="120" />
`;

export function patchStringsXml(xml) {
  if (xml.includes('focus_blocker_service_description')) return xml;
  const entry = '    <string name="focus_blocker_service_description">Blocks selected distracting apps and websites while your StudyOS Focus Timer is running.</string>\n';
  if (xml.includes('</resources>')) {
    return xml.replace('</resources>', `${entry}</resources>`);
  }
  return xml;
}

export function patchAndroidManifest(xml) {
  let out = xml;

  if (!out.includes('android.permission.QUERY_ALL_PACKAGES')) {
    out = out.replace(
      /<manifest([^>]*)>/,
      `$&\n    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />`
    );
  }

  const serviceBlock = `
        <activity
            android:name=".blocker.FocusBlockActivity"
            android:exported="false"
            android:excludeFromRecents="true"
            android:launchMode="singleTop"
            android:theme="@android:style/Theme.Material.NoActionBar" />

        <service
            android:name=".blocker.FocusBlockerAccessibilityService"
            android:exported="false"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/focus_blocker_service_config" />
        </service>
`;

  if (!out.includes('FocusBlockerAccessibilityService')) {
    out = out.replace('</application>', `${serviceBlock}    </application>`);
  }

  return out;
}

export function patchMainActivityJava(javaSrc) {
  let out = javaSrc;
  const importLine = 'import com.studyos.app.blocker.FocusBlockerPlugin;';
  if (!out.includes(importLine)) {
    out = out.replace(
      /(package\s+com\.studyos\.app;\s*\n)/,
      `$1\n${importLine}\nimport android.os.Bundle;\n`
    );
  }

  if (out.includes('registerPlugin(FocusBlockerPlugin.class)')) {
    return out;
  }

  if (/public\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)\s*\{/.test(out)) {
    return out.replace(
      /(public\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)\s*\{)/,
      `$1\n        registerPlugin(FocusBlockerPlugin.class);`
    );
  }

  return out.replace(
    /(public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/,
    `$1\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(FocusBlockerPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n`
  );
}

export function applyBlockerNative(androidAppRoot = path.resolve(__dirname, '..')) {
  const androidDir = path.join(androidAppRoot, 'android');
  const srcRoot = path.join(androidAppRoot, 'native', 'blocker');
  const destJavaDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'studyos', 'app', 'blocker');
  const resXmlDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'xml');
  const resValuesDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'values');
  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  const mainActivityPath = path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'studyos', 'app', 'MainActivity.java');
  const stringsPath = path.join(resValuesDir, 'strings.xml');

  if (!fs.existsSync(androidDir)) {
    throw new Error(`Android directory not found at ${androidDir}. Run "npx cap add android" first.`);
  }

  fs.mkdirSync(destJavaDir, { recursive: true });
  for (const file of fs.readdirSync(srcRoot)) {
    if (!file.endsWith('.java')) continue;
    fs.copyFileSync(path.join(srcRoot, file), path.join(destJavaDir, file));
  }

  fs.mkdirSync(resXmlDir, { recursive: true });
  fs.writeFileSync(path.join(resXmlDir, 'focus_blocker_service_config.xml'), ACCESSIBILITY_CONFIG_XML, 'utf8');

  if (fs.existsSync(stringsPath)) {
    const nextStrings = patchStringsXml(fs.readFileSync(stringsPath, 'utf8'));
    fs.writeFileSync(stringsPath, nextStrings, 'utf8');
  }

  if (fs.existsSync(manifestPath)) {
    const nextManifest = patchAndroidManifest(fs.readFileSync(manifestPath, 'utf8'));
    fs.writeFileSync(manifestPath, nextManifest, 'utf8');
  }

  if (fs.existsSync(mainActivityPath)) {
    const nextJava = patchMainActivityJava(fs.readFileSync(mainActivityPath, 'utf8'));
    fs.writeFileSync(mainActivityPath, nextJava, 'utf8');
  }

  console.log('[FocusBlocker] Native Java blocker files, XML config, Manifest, and MainActivity plugin registration applied.');
}

// Execute when run directly via CLI
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  applyBlockerNative();
}
