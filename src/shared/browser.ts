/**
 * Unified, Promise-first Chrome/Firefox WebExtension API wrapper.
 * Works cleanly in Chrome MV3 (service worker, content scripts, pages)
 * and Firefox MV3 (event pages, content scripts, sidebar/pages).
 */

type BrowserAPI = typeof chrome;

export const ext: BrowserAPI =
  typeof (globalThis as unknown as { browser?: BrowserAPI }).browser !== 'undefined'
    ? (globalThis as unknown as { browser: BrowserAPI }).browser
    : chrome;

export function isExtensionContextValid(): boolean {
  try {
    return Boolean(ext?.runtime?.id);
  } catch {
    return false;
  }
}

export function getAppVersion(): string {
  try {
    if (ext?.runtime?.getManifest) {
      return ext.runtime.getManifest().version;
    }
  } catch {
    // Fallback to build-time constant or default
  }
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '4.0.0';
}

export async function storageGet<T extends Record<string, unknown>>(
  keys?: string | string[] | null
): Promise<T> {
  if (!ext?.storage?.local) return {} as T;
  return new Promise<T>((resolve, reject) => {
    try {
      const maybePromise: unknown = ext.storage.local.get(keys ?? null, (result) => {
        const err = ext.runtime?.lastError;
        if (err) reject(new Error(err.message));
        else resolve((result ?? {}) as T);
      });
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<T>).then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

export async function storageSet(items: Record<string, unknown>): Promise<void> {
  if (!ext?.storage?.local) return;
  return new Promise<void>((resolve, reject) => {
    try {
      const maybePromise: unknown = ext.storage.local.set(items, () => {
        const err = ext.runtime?.lastError;
        if (err) reject(new Error(err.message));
        else resolve();
      });
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<void>).then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

export async function storageRemove(keys: string | string[]): Promise<void> {
  if (!ext?.storage?.local) return;
  return new Promise<void>((resolve, reject) => {
    try {
      const maybePromise: unknown = ext.storage.local.remove(keys, () => {
        const err = ext.runtime?.lastError;
        if (err) reject(new Error(err.message));
        else resolve();
      });
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<void>).then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

export async function sendRuntimeMessage<T = unknown>(
  message: Record<string, unknown>,
  timeoutMs = 15000
): Promise<T> {
  if (!isExtensionContextValid()) {
    throw new Error('Extension context invalidated. Please refresh the page.');
  }

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Background request timed out.'));
    }, timeoutMs);

    const finish = (fn: () => void) => {
      clearTimeout(timer);
      fn();
    };

    try {
      const maybePromise: unknown = ext.runtime.sendMessage(message, (response) => {
        const err = ext.runtime?.lastError;
        if (err) finish(() => reject(new Error(err.message)));
        else finish(() => resolve(response as T));
      });
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<T>).then(
          (res) => finish(() => resolve(res)),
          (err) => finish(() => reject(err))
        );
      }
    } catch (err) {
      finish(() => reject(err));
    }
  });
}

export async function hasHostPermissions(origins: string[]): Promise<boolean> {
  if (!ext?.permissions?.contains) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const maybePromise: unknown = ext.permissions.contains({ origins }, (granted) => {
        resolve(Boolean(granted));
      });
      if (maybePromise && typeof (maybePromise as Promise<boolean>).then === 'function') {
        (maybePromise as Promise<boolean>).then(resolve, () => resolve(false));
      }
    });
  } catch {
    return false;
  }
}

export async function requestHostPermissions(origins: string[]): Promise<boolean> {
  if (!ext?.permissions?.request) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const maybePromise: unknown = ext.permissions.request({ origins }, (granted) => {
        resolve(Boolean(granted));
      });
      if (maybePromise && typeof (maybePromise as Promise<boolean>).then === 'function') {
        (maybePromise as Promise<boolean>).then(resolve, () => resolve(false));
      }
    });
  } catch {
    return false;
  }
}

export function openExtensionPage(path: string): void {
  const url = ext.runtime.getURL(path);
  if (ext.tabs?.create) {
    ext.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

declare const __APP_VERSION__: string | undefined;
