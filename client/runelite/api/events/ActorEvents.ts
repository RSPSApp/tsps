import type { Actor, Player } from "../Client";
import type { Hitsplat } from "../Hitsplat";

/** An event about one actor. */
export abstract class ActorEvent {
    constructor(private readonly actor: Actor) {}

    getActor(): Actor {
        return this.actor;
    }
}

/** An actor started, changed or stopped its action animation: read it with `getActor().getAnimation()`. */
export class AnimationChanged extends ActorEvent {}

/** The server put a graphic (spot animation) on an actor or cleared one. One that ran out posts nothing. */
export class GraphicChanged extends ActorEvent {}

/** An actor's health bar reached zero. Posted once, until its health is above zero again. */
export class ActorDeath extends ActorEvent {}

/** A hit landed on an actor, also when four others already hide it. */
export class HitsplatApplied extends ActorEvent {
    constructor(actor: Actor, private readonly hitsplat: Hitsplat) {
        super(actor);
    }

    getHitsplat(): Hitsplat {
        return this.hitsplat;
    }
}

/** An actor said something. `getActor().setOverheadText()` changes what is drawn. */
export class OverheadTextChanged extends ActorEvent {
    constructor(actor: Actor, private readonly overheadText: string) {
        super(actor);
    }

    getOverheadText(): string {
        return this.overheadText;
    }
}

/** An actor turned to another, or away from everyone. */
export class InteractingChanged {
    constructor(
        private readonly source: Actor,
        private readonly target: Actor | null,
    ) {}

    getSource(): Actor {
        return this.source;
    }

    /** Null when it faces nobody, or somebody out of view. */
    getTarget(): Actor | null {
        return this.target;
    }
}

export abstract class PlayerEvent {
    constructor(private readonly player: Player) {}

    getPlayer(): Player {
        return this.player;
    }
}

/** A player came into view, the local player included. Posted just before the GameTick, so their name is known. */
export class PlayerSpawned extends PlayerEvent {
    getActor(): Actor {
        return this.getPlayer();
    }
}

/** A player left view. */
export class PlayerDespawned extends PlayerEvent {
    getActor(): Actor {
        return this.getPlayer();
    }
}

/** The server sent a player's look: name, combat level, gear and head icons. */
export class PlayerChanged extends PlayerEvent {}
