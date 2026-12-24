/* Shared Chromium discovery for the browser tests.
   CHROMIUM_PATH points at a Chromium binary; CHROMIUM_ARGS adds launch flags
   (space-separated, e.g. CHROMIUM_ARGS="--no-sandbox --disable-gpu") for
   root/sandbox/VM environments where the defaults cannot start. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!fs.existsSync(cache)) return undefined;
  const dirs = fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
  for (const dir of dirs) {
    for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-win/chrome.exe']) {
      const p = path.join(cache, dir, sub);
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

function chromiumArgs() {
  return String(process.env.CHROMIUM_ARGS || '').split(/\s+/).filter(Boolean);
}

function launchOptions() {
  const args = chromiumArgs();
  return { executablePath: findChromium(), args: args.length ? args : undefined };
}

module.exports = { findChromium, chromiumArgs, launchOptions };
