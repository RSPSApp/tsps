/**
 * The clock the world runs on: real time while playing the game. A replay slows, speeds up or stops it, and everything that times
 * itself by it (client cycles, graphics) follows.
 */
let speed = 1;
let sinceReal = 0;
let sinceClock = 0;

const realNow = (): number => globalThis.performance?.now?.() ?? Date.now();

/** Milliseconds on the world's clock; equal to `performance.now()` until a speed is set. */
export function clientNow(): number {
    return sinceClock + (realNow() - sinceReal) * speed;
}

/** 1 is normal, 0 stands still. The clock goes on from where it is. */
export function setClientClockSpeed(next: number): void {
    const real = realNow();
    sinceClock = clientNow();
    sinceReal = real;
    speed = next;
}
