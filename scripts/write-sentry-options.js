#!/usr/bin/env node

/**
 * Writes sentry.options.json from env.json. Sentry's native SDKs read it to start before React Native, so a crash
 * during launch is reported, and Metro bundles it into JS. The Android build (sentry.gradle) and the iOS build
 * phase (sentry-xcode.sh) copy it into the app. It holds the DSN, which stays out of git like the rest of env.json,
 * so the file is gitignored and written here on every install.
 *
 * Release, dist and environment are set in MainApplication.kt and AppDelegate.swift from the app's own version, to
 * match what App.js reports. Keep the other options in step with the Sentry.init call in App.js: in a release build
 * with this file, JS no longer restarts the native SDK, so native events only get the options set here.
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const envPath = path.join(root, 'env.json');
const optionsPath = path.join(root, 'sentry.options.json');

if (!fs.existsSync(envPath)) {
  console.warn('write-sentry-options: no env.json, so Sentry will start from JS only and miss crashes during launch');
  process.exit(0);
}

const dsn = JSON.parse(fs.readFileSync(envPath, 'utf8')).Error_reporting_DSN;
if (!dsn) {
  console.warn('write-sentry-options: env.json has no Error_reporting_DSN, so Sentry will start from JS only');
  process.exit(0);
}

const options = {
  dsn,
  enableAppHangTracking: false,
  enableAutoPerformanceTracing: false,
  enableAutoSessionTracking: false,
  tracesSampleRate: 0,
};

fs.writeFileSync(optionsPath, JSON.stringify(options, null, 2) + '\n');
console.log('✓ Generated sentry.options.json from env.json');
