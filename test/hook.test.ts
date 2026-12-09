import { describe, expect, test } from "bun:test";
import { installHooks } from "../src/hook";

describe("installHooks", () => {
  test("wraps functions assigned after install and keeps originals", () => {
    const target: any = {};
    const calls: string[] = [];
    const h = installHooks(target, ["f"], {
      after: (name, args, result) => calls.push(`${name}(${args.join(",")})=${result}`),
    });
    target.f = (a: number, b: number) => a + b;
    expect(target.f(1, 2)).toBe(3);
    expect(calls).toEqual(["f(1,2)=3"]);
    expect(h.raw.f!(2, 2)).toBe(4);
    expect(calls.length).toBe(1); // raw calls are not observed
  });

  test("wraps functions already present at install time", () => {
    const target: any = { g: () => "x" };
    let seen = 0;
    installHooks(target, ["g"], { after: () => seen++ });
    expect(target.g()).toBe("x");
    expect(seen).toBe(1);
  });

  test("before can observe args; errors in hooks do not break the page", () => {
    const target: any = {};
    installHooks(target, ["f"], {
      before: () => {
        throw new Error("boom");
      },
      after: () => {
        throw new Error("boom");
      },
    });
    target.f = () => 42;
    const err = console.error;
    console.error = () => {};
    try {
      expect(target.f()).toBe(42);
    } finally {
      console.error = err;
    }
  });

  test("reassignment rewraps the new function", () => {
    const target: any = {};
    const h = installHooks(target, ["f"], {});
    target.f = () => 1;
    target.f = () => 2;
    expect(target.f()).toBe(2);
    expect(h.raw.f!()).toBe(2);
  });

  test("onReady fires once every name is defined", () => {
    const target: any = {};
    let ready = 0;
    installHooks(target, ["a", "b"], { onReady: () => ready++ });
    target.a = () => 0;
    expect(ready).toBe(0);
    target.b = () => 0;
    target.b = () => 0;
    expect(ready).toBe(1);
  });
});

test("transform can replace the result the caller sees", () => {
  const target: any = {};
  const seen: any[] = [];
  installHooks(target, ["f"], {
    transform: (_n, _a, r) => r * 10,
    after: (_n, _a, r) => seen.push(r),
  });
  target.f = () => 4;
  expect(target.f()).toBe(40);
  expect(seen).toEqual([40]);
});
