import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key.startsWith("--") && i + 1 < argv.length) {
      args[key.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function findAndroidBuildTool(toolName) {
  const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (sdkRoot) {
    const buildToolsDir = path.join(sdkRoot, "build-tools");
    if (fs.existsSync(buildToolsDir)) {
      const versions = fs.readdirSync(buildToolsDir).sort().reverse();
      for (const ver of versions) {
        const candidate = path.join(buildToolsDir, ver, toolName);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return toolName;
}

function findHermesc() {
  const platformDir = process.platform === "darwin" ? "osx-bin" : "linux64-bin";
  const candidate = path.join(
    mobileDir,
    "node_modules",
    "react-native",
    "sdks",
    "hermesc",
    platformDir,
    "hermesc",
  );
  if (!fs.existsSync(candidate)) {
    throw new Error(`hermesc not found at ${candidate}`);
  }
  return candidate;
}

function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, {
    stdio: "inherit",
    ...opts,
  });
}

function main() {
  const startedAt = Date.now();
  const args = parseArgs(process.argv.slice(2));

  const baseApk = path.resolve(args["base-apk"] || path.join(mobileDir, ".base-apk-cache", "base.apk"));
  const outApk = path.resolve(args["out-apk"] || path.join(mobileDir, "dist", "app-release.apk"));
  const keystore = path.resolve(
    args.keystore || path.join(mobileDir, ".base-apk-cache", "base.keystore"),
  );
  const storePass = args["store-pass"] || process.env.ANDROID_KEYSTORE_PASSWORD || "android";
  const keyAlias = args["key-alias"] || process.env.ANDROID_KEY_ALIAS || "androiddebugkey";
  const keyPass = args["key-pass"] || process.env.ANDROID_KEY_PASSWORD || "android";

  if (!fs.existsSync(baseApk)) {
    throw new Error(`Base APK not found: ${baseApk}`);
  }
  if (!fs.existsSync(keystore)) {
    throw new Error(`Keystore not found: ${keystore}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rm-repack-"));
  try {
    const rawBundle = path.join(tmpDir, "index.android.js");
    const assetsDir = path.join(tmpDir, "assets-out");
    const repackStage = path.join(tmpDir, "stage");
    const bundleTarget = path.join(repackStage, "assets", "index.android.bundle");
    const unsignedApk = path.join(tmpDir, "unsigned.apk");
    const alignedApk = path.join(tmpDir, "aligned.apk");

    fs.mkdirSync(path.dirname(bundleTarget), { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(path.dirname(outApk), { recursive: true });

    console.log("[1/4] Bundling JS via Metro (expo export:embed)...");
    run(
      "npx",
      [
        "expo",
        "export:embed",
        "--platform",
        "android",
        "--dev",
        "false",
        "--entry-file",
        "index.ts",
        "--bundle-output",
        rawBundle,
        "--assets-dest",
        assetsDir,
        "--minify",
        "true",
      ],
      { cwd: mobileDir },
    );

    console.log("[2/4] Compiling Hermes bytecode (.hbc)...");
    const hermesc = findHermesc();
    run(hermesc, ["-emit-binary", "-O", "-w", "-out", bundleTarget, rawBundle], {
      cwd: mobileDir,
    });

    console.log("[3/4] Patching base APK with updated bundle...");
    fs.copyFileSync(baseApk, unsignedApk);
    try {
      run("zip", ["-q", "-d", unsignedApk, "META-INF/*.SF", "META-INF/*.RSA", "META-INF/*.DSA", "META-INF/*.EC", "META-INF/MANIFEST.MF"]);
    } catch {
      // Ignore if some signature patterns are absent.
    }
    run("zip", ["-q", "-u", unsignedApk, "assets/index.android.bundle"], {
      cwd: repackStage,
    });

    console.log("[4/4] Aligning & signing APK (arm64-v8a)...");
    const zipalign = findAndroidBuildTool("zipalign");
    const apksigner = findAndroidBuildTool("apksigner");

    run(zipalign, ["-f", "-p", "4", unsignedApk, alignedApk]);
    run(apksigner, [
      "sign",
      "--ks",
      keystore,
      "--ks-pass",
      `pass:${storePass}`,
      "--ks-key-alias",
      keyAlias,
      "--key-pass",
      `pass:${keyPass}`,
      "--out",
      outApk,
      alignedApk,
    ]);
    run(apksigner, ["verify", "--print-certs", outApk]);

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    const sizeMb = (fs.statSync(outApk).size / (1024 * 1024)).toFixed(1);
    console.log(`Fast APK repack completed in ${elapsedSec}s (${sizeMb} MB) -> ${outApk}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
