import { SeededRng } from "@frontline/game-core";

export { FakeClock } from "./fake-clock.js";

export function createTestRng(seed = 12345): SeededRng {
  return new SeededRng(seed);
}
