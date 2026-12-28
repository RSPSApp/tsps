import { TickStopwatch } from "../../../../util/TickStopwatch";
import { GameConstants } from "../../../GameConstants";

export class HitDamageCache {
    private stopwatch: TickStopwatch;
    private damage: number;
    /** The last attack of theirs that landed, whatever its damage; not started when only a recoil, burn or thrall hurt. */
    private readonly attack = new TickStopwatch();
    /** That attack's place among all that landed, so two on one tick still have an order; 0 without one. */
    private attackOrder = 0;
    private static attacks = 0;

    constructor(damage: number) {
        this.damage = damage;
        this.stopwatch = new TickStopwatch().reset();
    }

    public getDamage(): number {
        return this.damage;
    }

    public incrementDamage(damage: number): void {
        this.damage += damage;
        this.stopwatch.reset();
    }

    public noteAttack(): void {
        this.attack.reset();
        this.attackOrder = ++HitDamageCache.attacks;
    }

    public getAttackOrder(): number {
        return this.attackOrder;
    }

    /** Ticks since their last attack landed (or, without one, since their last damage). */
    public ticksSinceAttack(): number {
        const elapsed = this.attack.elapsed();
        return Math.round((Number.isFinite(elapsed) ? elapsed : this.stopwatch.elapsed()) / GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE);
    }

    public getStopwatch(): number {
        return this.stopwatch.elapsed();
    }
}
