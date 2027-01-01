import type { Actor } from "../Client";

abstract class SoundEvent {
    private consumed = false;

    constructor(
        private readonly source: Actor | null,
        private readonly soundId: number,
        private readonly delay: number,
    ) {}

    /** Who makes the sound with an animation or graphic; null for one the server or a script plays. */
    getSource(): Actor | null {
        return this.source;
    }

    getSoundId(): number {
        return this.soundId;
    }

    /** Client cycles until it starts. */
    getDelay(): number {
        return this.delay;
    }

    /** The sound isn't played. */
    consume(): void {
        this.consumed = true;
    }

    isConsumed(): boolean {
        return this.consumed;
    }
}

/** A sound is about to play at the player: one of the interface, or of the player's own animation. None while sound effects are muted. */
export class SoundEffectPlayed extends SoundEvent {}

/** A sound is about to play somewhere in the scene. None while area sounds are muted. */
export class AreaSoundEffectPlayed extends SoundEvent {
    constructor(
        source: Actor | null,
        soundId: number,
        private readonly sceneX: number,
        private readonly sceneY: number,
        private readonly range: number,
        delay: number,
    ) {
        super(source, soundId, delay);
    }

    getSceneX(): number {
        return this.sceneX;
    }

    getSceneY(): number {
        return this.sceneY;
    }

    /** How many tiles away it can be heard. */
    getRange(): number {
        return this.range;
    }
}
