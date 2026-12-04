/**
 * Cross-browser WebExtension API abstraction.
 * Supports Chrome, Edge, Brave, Opera, Vivaldi, Firefox, and Safari MV3.
 */

const raw = globalThis.browser ?? globalThis.chrome;
const isPromiseNativeNamespace = Boolean(globalThis.browser?.runtime?.id);

function promisify(fn, ctx) {
  return (...args) => {
    if (typeof fn !== 'function') {
      return Promise.reject(new Error('Extension API method unavailable'));
    }

    // Firefox / Safari `browser.*` APIs natively return Promises and reject trailing callbacks
    if (isPromiseNativeNamespace) {
      try {
        const res = fn.apply(ctx, args);
        if (res && typeof res.then === 'function') {
          return res;
        }
        return Promise.resolve(res);
      } catch (err) {
        return Promise.reject(err);
      }
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const result = fn.call(ctx, ...args, (res) => {
          if (settled) return;
          settled = true;
          const err = raw?.runtime?.lastError;
          if (err) {
            reject(new Error(err.message || String(err)));
          } else {
            resolve(res);
          }
        });
        if (result && typeof result.then === 'function') {
          result.then(
            (val) => {
              if (!settled) {
                settled = true;
                resolve(val);
              }
            },
            (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
        }
      } catch (err) {
        try {
          const promiseResult = fn.apply(ctx, args);
          if (promiseResult && typeof promiseResult.then === 'function') {
            promiseResult.then(resolve, reject);
          } else {
            resolve(promiseResult);
          }
        } catch (innerErr) {
          reject(innerErr);
        }
      }
    });
  };
}

function createStorageArea(area) {
  if (!area) return null;
  return {
    get: (keys) => promisify(area.get, area)(keys),
    set: (items) => promisify(area.set, area)(items),
    remove: (keys) => promisify(area.remove, area)(keys),
    clear: () => promisify(area.clear, area)(),
  };
}

export const browserAPI = {
  isExtensionContext: Boolean(raw?.runtime?.id),
  runtime: {
    get id() {
      return raw?.runtime?.id || null;
    },
    getURL: (path) => (raw?.runtime?.getURL ? raw.runtime.getURL(path) : path),
    sendMessage: (message) => promisify(raw?.runtime?.sendMessage, raw?.runtime)(message),
    openOptionsPage: () => promisify(raw?.runtime?.openOptionsPage, raw?.runtime)(),
    onMessage: raw?.runtime?.onMessage,
    onInstalled: raw?.runtime?.onInstalled,
    onStartup: raw?.runtime?.onStartup,
  },
  storage: {
    local: createStorageArea(raw?.storage?.local),
    session: createStorageArea(raw?.storage?.session),
    onChanged: raw?.storage?.onChanged,
  },
  tabs: {
    create: (props) => promisify(raw?.tabs?.create, raw?.tabs)(props),
  },
  alarms: {
    create: (name, info) => raw?.alarms?.create?.(name, info),
    clear: (name) => promisify(raw?.alarms?.clear, raw?.alarms)(name),
    onAlarm: raw?.alarms?.onAlarm,
  },
  action: {
    setBadgeText: (details) => promisify(raw?.action?.setBadgeText, raw?.action)(details),
    setBadgeBackgroundColor: (details) =>
      promisify(raw?.action?.setBadgeBackgroundColor, raw?.action)(details),
  },
};

export function detectBrowserFamily() {
  const ua = globalThis.navigator?.userAgent || '';
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/OPR\//i.test(ua)) return 'Opera';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) return 'Safari';
  if (/Brave/i.test(ua) || globalThis.navigator?.brave) return 'Brave';
  if (/Vivaldi/i.test(ua)) return 'Vivaldi';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  return 'Unknown';
}
