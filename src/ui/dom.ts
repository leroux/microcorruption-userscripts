/** Marker attribute on every element we create, so our observers ignore them. */
export const OURS = "data-mcplus";

/** A Range over characters [start, end) of el's text, spanning nested text nodes. */
export function textRange(el: Node, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let range: Range | null = null;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.data.length;
    if (!range && start < pos + len) {
      range = document.createRange();
      range.setStart(n, start - pos);
    }
    if (range && end <= pos + len) {
      range.setEnd(n, end - pos);
      return range;
    }
    pos += len;
  }
  return null;
}

export function isOurs(n: Node | null): boolean {
  for (let e: Node | null = n; e; e = e.parentNode) {
    if (e instanceof Element && e.hasAttribute(OURS)) return true;
  }
  return false;
}

/**
 * Calls fn (at most once per animation frame) whenever the page's DOM
 * changes, ignoring changes inside our own elements.
 */
export function onPageChange(fn: () => void): () => void {
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      try {
        fn();
      } catch (err) {
        console.error("[mc+] refresh failed", err);
      }
    });
  };
  const mo = new MutationObserver((records) => {
    if (records.some((r) => !isOurs(r.target))) schedule();
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  schedule();
  return schedule;
}

/** Set a React-controlled input's value so React notices. */
export function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, any> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v);
  }
  el.append(...children);
  return el;
}
