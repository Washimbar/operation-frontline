import { describe, expect, it } from "vitest";

import { EventBus } from "./event-bus.js";

interface TestEvents {
  score: { readonly points: number };
  reset: undefined;
}

describe("EventBus", () => {
  it("delivers typed events and supports unsubscribe", () => {
    const bus = new EventBus<TestEvents>();
    const received: number[] = [];

    const off = bus.on("score", (e) => {
      received.push(e.points);
    });

    bus.emit("score", { points: 10 });
    off();
    bus.emit("score", { points: 20 });

    expect(received).toEqual([10]);
  });
});
