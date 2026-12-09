type Fn = (...args: any[]) => any;

export interface HookHandlers {
  before?: (name: string, args: any[]) => void;
  /** May replace the value the page receives. Runs before `after`. */
  transform?: (name: string, args: any[], result: any) => any;
  after?: (name: string, args: any[], result: any) => void;
  /** Called once, when every hooked name has been defined. */
  onReady?: () => void;
}

export interface Hooks {
  /** The unwrapped originals; calling these is not observed by the handlers. */
  raw: Record<string, Fn | undefined>;
}

/**
 * Intercept global functions that are assigned later (the Go WASM runtime sets
 * `msp430_*` on window when it starts) by installing accessors in their place.
 * The page's calls go through the wrapper; ours go through `raw`.
 */
export function installHooks(target: any, names: string[], h: HookHandlers): Hooks {
  const raw: Record<string, Fn | undefined> = {};
  const wrapped: Record<string, Fn | undefined> = {};
  let ready = false;

  const safe = (label: string, f: () => void) => {
    try {
      f();
    } catch (err) {
      console.error(`[mc+] ${label} hook failed`, err);
    }
  };

  const checkReady = () => {
    if (!ready && names.every((n) => raw[n])) {
      ready = true;
      if (h.onReady) safe("onReady", h.onReady);
    }
  };

  const wrap = (name: string, fn: Fn): Fn =>
    function (this: unknown, ...args: any[]) {
      if (h.before) safe(name, () => h.before!(name, args));
      let result = fn.apply(this, args);
      if (h.transform) {
        const r0 = result;
        try {
          result = h.transform(name, args, r0);
        } catch (err) {
          console.error(`[mc+] ${name} transform failed`, err);
          result = r0;
        }
      }
      if (h.after) safe(name, () => h.after!(name, args, result));
      return result;
    };

  const set = (name: string, fn: unknown) => {
    if (typeof fn === "function") {
      raw[name] = fn as Fn;
      wrapped[name] = wrap(name, fn as Fn);
    } else {
      raw[name] = wrapped[name] = fn as any;
    }
  };

  for (const name of names) {
    const existing = target[name];
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: () => wrapped[name],
      set: (fn) => {
        set(name, fn);
        checkReady();
      },
    });
    if (existing !== undefined) set(name, existing);
  }
  checkReady();
  return { raw };
}
