// Finds an installed Chrome, Chromium or Edge. CHROME_PATH wins. Nothing is downloaded.
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { homedir, platform } from 'node:os';

const usable = (file) => { try { accessSync(file, platform() === 'win32' ? constants.F_OK : constants.X_OK); return true; } catch { return false; } };

export function findChrome() {
  if (process.env.CHROME_PATH) {
    if (!usable(process.env.CHROME_PATH)) throw new Error(`CHROME_PATH points to ${process.env.CHROME_PATH}, which cannot be run`);
    return process.env.CHROME_PATH;
  }
  const list = [];
  if (platform() === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) if (base) {
      list.push(join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(base, 'Chromium', 'Application', 'chrome.exe'), join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (platform() === 'darwin') {
    for (const base of ['/Applications', join(homedir(), 'Applications')]) list.push(join(base, 'Google Chrome.app/Contents/MacOS/Google Chrome'), join(base, 'Chromium.app/Contents/MacOS/Chromium'), join(base, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'));
  } else {
    for (const dir of [...(process.env.PATH ?? '').split(delimiter), '/usr/bin', '/usr/local/bin', '/snap/bin', '/opt/google/chrome']) if (dir) for (const name of ['google-chrome', 'google-chrome-stable', 'chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) list.push(join(dir, name));
  }
  const found = list.find(usable);
  if (!found) throw new Error('No Chrome, Chromium or Edge found. Install one, or set CHROME_PATH to its program file.');
  return found;
}
