/**
 * Unified, Promise-first Chrome/Brave/Edge/Firefox WebExtension API wrapper.
 * Properly handles APIs that are unavailable in content scripts (like permissions & tabs)
 * by delegating cleanly to the background worker.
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
    // Fallback
  }
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '4.1.0';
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

/** Calls back when stored data changes, e.g. a sync in another tab or a background price refresh. */
export function onStorageChanged(callback: () => void): () => void {
  if (!ext?.storage?.onChanged) return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listener = () => {
    clearTimeout(timer);
    timer = setTimeout(callback, 250); // one sync writes many keys
  };
  ext.storage.onChanged.addListener(listener);
  return () => {
    clearTimeout(timer);
    if (isExtensionContextValid()) ext.storage.onChanged.removeListener(listener);
  };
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

/**
 * Checks host permissions cleanly from BOTH extension pages AND content scripts.
 * (In content scripts, chrome.permissions is undefined, so we query the background worker.)
 */
export async function hasHostPermissions(origins: string[]): Promise<boolean> {
  if (ext?.permissions?.contains) {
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

  // Content script path: ask background worker
  try {
    const res = await sendRuntimeMessage<{ granted?: boolean }>({
      type: 'CHECK_HOST_PERMISSIONS',
      origins,
    });
    return Boolean(res?.granted);
  } catch {
    return true;
  }
}

/**
 * Requests host permissions when running in an extension page (popup/dashboard/options).
 * When called from a content script (where permissions.request is unavailable),
 * opens the extension Options page via the background worker so the user can grant in 1 click.
 */
export async function requestHostPermissions(origins: string[]): Promise<boolean> {
  if (ext?.permissions?.request) {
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

  // Content script fallback: open extension options page via background worker
  openExtensionPage('options.html?grant=1');
  return false;
}

/**
 * Opens an internal extension HTML page cleanly from BOTH extension pages AND content scripts.
 */
export function openExtensionPage(path: string): void {
  const cleanPath = path.replace(/^\/+/, '');
  if (ext?.tabs?.create) {
    const url = ext.runtime.getURL(cleanPath);
    ext.tabs.create({ url });
    return;
  }

  // Content script cannot call chrome.tabs.create and Brave/Chrome block window.open(chrome-extension://...)
  sendRuntimeMessage({ type: 'OPEN_EXTENSION_PAGE', path: cleanPath }).catch(() => {
    try {
      window.open(ext.runtime.getURL(cleanPath), '_blank', 'noopener,noreferrer');
    } catch {
      // Ignore
    }
  });
}

declare const __APP_VERSION__: string | undefined;
