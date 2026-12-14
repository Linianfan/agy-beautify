import * as nodeFs from 'node:fs';
import { createRequire } from 'node:module';

let loadedOriginalFs = null;
try {
  const req = createRequire(import.meta.url);
  const mod = req('original-fs');
  if (mod && typeof mod.openSync === 'function' && typeof mod.existsSync === 'function') {
    loadedOriginalFs = mod;
  }
} catch {}

/**
 * Unpatched filesystem (`original-fs` under Electron, falling back to `node:fs` in plain Node).
 * Prevents Electron's ASAR virtual filesystem from caching open OS handles on `.asar` files.
 */
export const rawFs = loadedOriginalFs || nodeFs;
export const hasOriginalFs = Boolean(loadedOriginalFs);

/**
 * Temporarily disable Electron ASAR virtual filesystem interception for synchronous checks/reads.
 */
export function withNoAsar(fn) {
  let hadPrev = false;
  let prevVal;
  let setOk = false;
  try {
    hadPrev = Object.prototype.hasOwnProperty.call(process, 'noAsar');
    prevVal = process.noAsar;
    process.noAsar = true;
    setOk = true;
  } catch {}
  try {
    return fn(rawFs);
  } finally {
    if (setOk) {
      try {
        if (hadPrev) process.noAsar = prevVal;
        else delete process.noAsar;
      } catch {
        try { process.noAsar = prevVal; } catch {}
      }
    }
  }
}

/**
 * Disable Electron virtual ASAR handling process-wide for unpacked Sidecar / MCP / Hook scripts.
 */
export function disableElectronAsar() {
  try {
    process.noAsar = true;
    return true;
  } catch {
    return false;
  }
}
