import type { NPC } from "../Client";

/** An NPC as the NPC events carry it: RuneLite's NPC, with our store's fields for it. */
export interface NpcRef extends NPC {
    /** The client's ECS id for the NPC (stable while it is loaded). */
    readonly ecsId: number;
    /** `getIndex()`. */
    readonly index: number;
    /** `getId()`. */
    readonly id: number;
}

/** A server NPC came into view (RuneLite's NpcSpawned). */
export class NpcSpawned {
    constructor(private readonly npc: NpcRef) {}

    getNpc(): NpcRef {
        return this.npc;
    }

    getActor(): NPC {
        return this.npc;
    }
}

/** A server NPC left view or was removed (RuneLite's NpcDespawned). */
export class NpcDespawned {
    constructor(private readonly npc: NpcRef) {}

    getNpc(): NpcRef {
        return this.npc;
    }

    getActor(): NPC {
        return this.npc;
    }
}

/** A server NPC's type changed, e.g. a transform (RuneLite's NpcChanged). */
export class NpcChanged {
    constructor(
        private readonly npc: NpcRef,
        private readonly oldId: number,
    ) {}

    getNpc(): NpcRef {
        return this.npc;
    }

    /** The type id before the change. */
    getOld(): number {
        return this.oldId;
    }
}
