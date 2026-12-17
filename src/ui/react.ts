import type { PageUi } from "../session";

/**
 * Reaches the debugger's own React callbacks through React's fiber tree. The
 * debugger console component receives `reset` (clears console output, cycle
 * counter, unlocked flag) and `setCpuDisplayUpdate` (makes the page poll the
 * emulator and redraw) as props.
 */
function findProps(el: Element | null, want: string[]): Record<string, any> | null {
  if (!el) return null;
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
  let f = key ? (el as any)[key] : null;
  for (let i = 0; f && i < 40; i++, f = f.return) {
    const p = f.memoizedProps;
    if (p && typeof p === "object" && want.every((k) => typeof p[k] === "function")) return p;
  }
  return null;
}

export class ReactBridge implements PageUi {
  /** Called when we ask the page to redraw (see PollGuard). */
  onRefresh: () => void = () => {};

  private props() {
    return findProps(document.querySelector(".textentrywrap"), ["reset", "setCpuDisplayUpdate"]);
  }

  get available() {
    return !!this.props();
  }

  resetDisplay(): boolean {
    const p = this.props();
    if (!p) return false;
    p.reset();
    return true;
  }

  refresh(): boolean {
    const ok = this.setPolling(true);
    if (ok) this.onRefresh();
    return ok;
  }

  /** Turn the page's emulator polling loop on or off. */
  setPolling(on: boolean): boolean {
    const p = this.props();
    if (!p) return false;
    p.setCpuDisplayUpdate(on);
    return true;
  }

  /** Append lines to the debugger console, the way the site's own commands do. */
  print(text: string): boolean {
    const p = findProps(document.querySelector(".textentrywrap"), ["setText"]);
    if (!p) return false;
    p.setText((t: string) => t + "\n" + text);
    return true;
  }
}
