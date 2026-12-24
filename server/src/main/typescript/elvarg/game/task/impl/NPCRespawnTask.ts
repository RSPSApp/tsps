import { Task } from "../Task";
import { NPC } from "../../entity/impl/npc/NPC";
import { NpcSpawnLineage } from "../../entity/impl/npc/NpcSpawnLineage";
import { World } from "../../World";

export class NPCRespawnTask extends Task {
    /** The respawn each dead NPC is waiting for. */
    private static readonly waiting = new WeakMap<NPC, NPCRespawnTask>();
    private npc: NPC;
    constructor(npc: NPC, ticks: number) {
    super(ticks);
    this.npc = npc;
    NPCRespawnTask.waiting.set(npc, this);
    }

    /** Brings a dead NPC back now instead of when its wait is over; false when it isn't waiting for one. */
    public static bringBack(npc: NPC): boolean {
        const task = NPCRespawnTask.waiting.get(npc);
        if (!task?.isRunning()) return false;
        task.execute();
        return true;
    }

    public execute() {
        this.stop();
        if (NPCRespawnTask.waiting.get(this.npc) === this) NPCRespawnTask.waiting.delete(this.npc);
        // Its source was reloaded or removed: the replacement is already in the world.
        if (this.npc.getSpawnLineage()?.isRetired()) {
            return;
        }
        const clone = this.npc.clone();
        const key = this.npc.getUniqueKey();
        // A unique NPC another spawn already brought back stays single.
        if (key !== null && !NpcSpawnLineage.claimUnique(key, clone)) {
            return;
        }
        World.getAddNPCQueue().push(clone);
    }
}
