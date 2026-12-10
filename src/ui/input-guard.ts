import { CpuState } from "../emu";
import type { Session } from "../session";
import type { ReactBridge } from "./react";

/** Page calls that run the CPU; after one, the site asks for input again if the CPU waits. */
const RUNS = new Set(["msp430_step", "msp430_step_over", "msp430_step_out", "msp430_stepn", "msp430_continue", "msp430_send_input", "msp430_reset"]);

const CHECK_MS = 700;

/**
 * Safety net for the site's input box. The site opens it when its polling
 * loop sees the CPU waiting for input. If the CPU is waiting and the box is
 * not open (and the user did not dismiss it with Escape or "wait"), ask the
 * site to poll again so it opens the box, and log that it happened.
 */
export class InputGuard {
  /** The user closed the box; stays closed until the next command that runs the CPU. */
  private dismissed = false;
  /** Consecutive checks that found the CPU waiting with no box. */
  private misses = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private session: Session,
    private bridge: ReactBridge,
  ) {}

  /** Called after every page call to an msp430_* function. */
  onCall(name: string) {
    if (RUNS.has(name)) {
      this.dismissed = false;
      this.misses = 0;
    }
  }

  install() {
    document.addEventListener(
      "keydown",
      (ev) => {
        if (ev.key === "Escape" && (ev.target as Element | null)?.id === "io_input_box") this.dismissed = true;
      },
      true,
    );
    document.addEventListener(
      "click",
      (ev) => {
        if ((ev.target as Element | null)?.closest?.("#io_wait")) this.dismissed = true;
      },
      true,
    );
    this.timer ??= setInterval(() => this.check(), CHECK_MS);
  }

  check() {
    const cpu = this.session.cpu;
    if (!cpu || this.dismissed || !document.getElementById("asmbox") || document.getElementById("io_input_box")) {
      this.misses = 0;
      return;
    }
    let state: number;
    try {
      state = this.session.emu.state(cpu);
    } catch {
      return;
    }
    if (state !== CpuState.WaitingInput) {
      this.misses = 0;
      return;
    }
    // The site polls every 100 ms, so one miss can be a race; two in a row is not.
    if (++this.misses < 2) return;
    console.warn(`[mc+] the CPU is waiting for input but the site's input box is not open; asking the site to show it (attempt ${this.misses - 1})`);
    if (this.misses === 2) this.bridge.refresh();
    else {
      // Polling may be flagged on with no loop running: switch it off, then on.
      this.bridge.setPolling(false);
      setTimeout(() => this.bridge.refresh(), 50);
    }
    if (this.misses >= 6) {
      console.error("[mc+] could not get the site to show its input box; please report this with the console log");
      this.dismissed = true; // stop retrying until the next command
    }
  }
}
