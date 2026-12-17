// Timing and peak from 117HD EnvironmentManager at 828a758e.
export const HD_LIGHTNING_TINT = 0.25;
const FLASH_PEAK = 7;
const FLASH_DECAY_PER_MS = 0.08;

export class HdLegacyLightning {
    private nextStrike?: number;
    private lastStrike = -Infinity;

    constructor(private readonly random = Math.random) {}

    update(now: number, enabled: boolean): number {
        if (!enabled) {
            this.nextStrike = undefined;
            this.lastStrike = -Infinity;
            return 0;
        }
        if (this.nextStrike === undefined || now >= this.nextStrike) {
            this.lastStrike = this.nextStrike ?? -Infinity;
            const rapid = this.random() <= 0.5;
            const min = rapid ? 40 : 5500;
            const max = rapid ? 150 : 17000;
            this.nextStrike = now + min + (max - min) * this.random();
        }
        return Math.max(0, FLASH_PEAK - (now - this.lastStrike) * FLASH_DECAY_PER_MS);
    }
}
