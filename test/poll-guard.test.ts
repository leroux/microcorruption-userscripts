import { expect, test } from "bun:test";
import { PollGuard } from "../src/ui/poll-guard";

function setup(present = true) {
  const calls: boolean[] = [];
  const guard = new PollGuard((on) => (calls.push(on), present), 20, 5);
  const poll = () => {
    guard.onCall("msp430_snapshot_all");
    guard.onCall("msp430_renderable_memory");
  };
  return { guard, calls, poll };
}

test("leaves a working polling loop alone", async () => {
  const { guard, calls, poll } = setup();
  guard.onCall("msp430_step");
  poll();
  await Bun.sleep(50);
  expect(calls).toEqual([]);
});

test("restarts polling when no poll follows a command", async () => {
  const { guard, calls, poll } = setup();
  guard.onCall("msp430_step");
  guard.onCall("msp430_snapshot_all"); // a console command's own read, not a poll
  for (let i = 0; i < 100 && calls.length < 2; i++) await Bun.sleep(1);
  poll();
  await Bun.sleep(50);
  expect(calls).toEqual([false, true]);
});

test("gives up when the debugger is not on the page", async () => {
  const { guard, calls } = setup(false);
  guard.onCall("msp430_continue");
  await Bun.sleep(80);
  expect(calls).toEqual([false]);
});
