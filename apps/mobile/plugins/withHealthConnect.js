const {
  withAndroidManifest,
  withGradleProperties,
  withMainActivity,
} = require("@expo/config-plugins");

const HC_PERMISSIONS = [
  "android.permission.health.READ_SLEEP",
  "android.permission.health.READ_HEART_RATE",
  "android.permission.health.READ_RESTING_HEART_RATE",
  "android.permission.health.READ_HEART_RATE_VARIABILITY",
  "android.permission.health.READ_WEIGHT",
  "android.permission.health.READ_STEPS",
  "android.permission.health.READ_OXYGEN_SATURATION",
  "android.permission.health.READ_RESPIRATORY_RATE",
  "android.permission.health.READ_ACTIVE_CALORIES_BURNED",
  "android.permission.health.READ_FLOORS_CLIMBED",
];

function ensureHealthConnectManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest["uses-permission"] = manifest["uses-permission"] || [];
    const existing = new Set(
      manifest["uses-permission"].map((p) => p?.$?.["android:name"]).filter(Boolean),
    );
    for (const perm of HC_PERMISSIONS) {
      if (!existing.has(perm)) {
        manifest["uses-permission"].push({ $: { "android:name": perm } });
      }
    }

    const app = manifest.application?.[0];
    if (app) {
      const mainAct = app.activity?.[0];
      if (mainAct) {
        mainAct["intent-filter"] = mainAct["intent-filter"] || [];
        const hasRationale = mainAct["intent-filter"].some((f) =>
          (f.action || []).some(
            (a) => a?.$?.["android:name"] === "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE",
          ),
        );
        if (!hasRationale) {
          mainAct["intent-filter"].push({
            action: [{ $: { "android:name": "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE" } }],
          });
        }
      }

      // Android 14+ (OriginOS / Pixel / OneUI) requires ViewPermissionUsageActivity alias
      app["activity-alias"] = app["activity-alias"] || [];
      const hasAlias = app["activity-alias"].some(
        (a) => a?.$?.["android:name"] === "ViewPermissionUsageActivity",
      );
      if (!hasAlias) {
        app["activity-alias"].push({
          $: {
            "android:name": "ViewPermissionUsageActivity",
            "android:exported": "true",
            "android:targetActivity": ".MainActivity",
            "android:permission": "android.permission.START_VIEW_PERMISSION_USAGE",
          },
          "intent-filter": [
            {
              action: [{ $: { "android:name": "android.intent.action.VIEW_PERMISSION_USAGE" } }],
              category: [{ $: { "android:name": "android.intent.category.HEALTH_PERMISSIONS" } }],
            },
          ],
        });
      }
    }
    return cfg;
  });
}

function ensureMainActivityDelegate(config) {
  return withMainActivity(config, (cfg) => {
    let src = cfg.modResults.contents;
    const importLine =
      "import dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate";
    if (!src.includes(importLine)) {
      src = src.replace(
        "import com.facebook.react.ReactActivity",
        `import com.facebook.react.ReactActivity\n${importLine}`,
      );
    }
    const delegateCall = "HealthConnectPermissionDelegate.setPermissionDelegate(this)";
    if (!src.includes(delegateCall)) {
      if (src.includes("super.onCreate(null)")) {
        src = src.replace(
          "super.onCreate(null)",
          `super.onCreate(null)\n    ${delegateCall}`,
        );
      } else if (src.includes("super.onCreate(savedInstanceState)")) {
        src = src.replace(
          "super.onCreate(savedInstanceState)",
          `super.onCreate(savedInstanceState)\n    ${delegateCall}`,
        );
      }
    }
    cfg.modResults.contents = src;
    return cfg;
  });
}

function ensureMinSdk26(config) {
  return withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const idx = props.findIndex((p) => p.type === "property" && p.key === "android.minSdkVersion");
    if (idx >= 0) {
      const cur = Number.parseInt(String(props[idx].value), 10);
      if (!Number.isFinite(cur) || cur < 26) props[idx].value = "26";
    } else {
      props.push({ type: "property", key: "android.minSdkVersion", value: "26" });
    }
    return cfg;
  });
}

module.exports = function withHealthConnect(config) {
  config = ensureHealthConnectManifest(config);
  config = ensureMainActivityDelegate(config);
  config = ensureMinSdk26(config);
  return config;
};
