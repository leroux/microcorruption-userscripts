import { MUTATING } from "../session";

/** The site polls every 100 ms, so a healthy loop has polled by then. */
const CHECK_MS = 250;
/** Time for React to render "polling off" before we switch it back on. */
const RESTART_MS = 30;
const MAX_RESTARTS = 5;

/**
 * Works around a race in the site that freezes the registers, memory and
 * current instruction. When the site's polling loop sees the CPU stopped, it
 * clears its timer and sets its "polling" state to false. If the next command
 * sets that state back to true before React has rendered the false, React sees
 * no change and never starts a new timer. The state then stays true with no
 * timer running, so later commands can't start one either.
 *
 * After every command that should redraw the page, check that the loop
 * polled; if it didn't, switch polling off and on again to restart it.
 */
export class PollGuard {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private restarts = 0;
  private lastCall = "";

  constructor(
    /** Sets the site's polling state; false if the debugger isn't on the page. */
    private setPolling: (on: boolean) => boolean,
    private checkMs = CHECK_MS,
    private restartMs = RESTART_MS,
  ) {}

  /** Called after every page call to an msp430_* function. */
  onCall(name: string) {
    // Console commands read a snapshot too; only the loop also reads memory right after it.
    const polled = name === "msp430_renderable_memory" && this.lastCall === "msp430_snapshot_all";
    this.lastCall = name;
    if (polled) this.disarm();
    else if (name in MUTATING) this.expectPoll();
  }

  /** The page was told to redraw: make sure it does. */
  expectPoll() {
    // Keep a running timer, so that quick stepping can't postpone the check forever.
    this.timer ??= setTimeout(() => this.restart(), this.checkMs);
  }

  private disarm() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.restarts = 0;
  }

  private restart() {
    if (++this.restarts > MAX_RESTARTS || !this.setPolling(false)) {
      this.disarm();
      return;
    }
    this.timer = setTimeout(() => {
      this.setPolling(true);
      this.timer = null;
      this.expectPoll();
    }, this.restartMs);
  }
}
