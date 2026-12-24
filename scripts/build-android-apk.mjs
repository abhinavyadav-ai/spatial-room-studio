import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import os from 'node:os';

const root = process.cwd();
const androidDir = path.join(root, 'android');
const releaseDir = path.join(root, 'release');

function resolveJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin', 'javac.exe'))) {
    return process.env.JAVA_HOME;
  }
  const jbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
  if (fs.existsSync(path.join(jbr, 'bin', 'javac.exe'))) {
    return jbr;
  }
  return process.env.JAVA_HOME || '';
}

function resolveAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return '';
}

const javaHome = resolveJavaHome();
const androidSdk = resolveAndroidSdk();
const env = {
  ...process.env,
  ...(javaHome ? { JAVA_HOME: javaHome } : {}),
  ...(androidSdk ? { ANDROID_HOME: androidSdk, ANDROID_SDK_ROOT: androidSdk } : {}),
  PATH: `${javaHome ? path.join(javaHome, 'bin') + path.delimiter : ''}${process.env.PATH || ''}`,
};

const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
execSync(`${gradlew} assembleDebug assembleRelease --no-daemon --console=plain`, {
  cwd: androidDir,
  stdio: 'inherit',
  env,
});

fs.mkdirSync(releaseDir, { recursive: true });

const builtDebugApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!fs.existsSync(builtDebugApk)) {
  throw new Error(`Expected Debug APK was not generated at ${builtDebugApk}`);
}
const outDebugApk = path.join(releaseDir, 'SpatialRoomStudio-debug.apk');
fs.copyFileSync(builtDebugApk, outDebugApk);

const builtReleaseApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!fs.existsSync(builtReleaseApk)) {
  throw new Error(`Expected Release APK was not generated at ${builtReleaseApk}`);
}
const outReleaseApk = path.join(releaseDir, 'SpatialRoomStudio.apk');
fs.copyFileSync(builtReleaseApk, outReleaseApk);

const stats = fs.statSync(outReleaseApk);
console.log(`Release APK ready: ${outReleaseApk} (${(stats.size / (1024 * 1024)).toFixed(2)} MB)`);
