// The scene's random numbers. A seeded generator (Park–Miller), as in the design, so every visit
// draws the same city: the same wall colours, trees, cars and lit windows.

export const START_SEED = 21;

export class Random {
  /** The generator's state. The page hands it to the background thread and takes it back, so the
   *  draws happen in the design's order across both. */
  state: number;

  constructor(state = START_SEED) {
    this.state = state;
  }

  /** A number from 0 (exclusive) to 1 (exclusive). */
  next(): number {
    this.state = (this.state * 16807) % 2147483647;
    return this.state / 2147483647;
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)] as T;
  }
}
