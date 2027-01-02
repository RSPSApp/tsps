import type { WorldEntity } from "../WorldEntity";
import type { WorldView } from "../WorldView";

abstract class WorldViewEvent {
    constructor(private readonly worldView: WorldView) {}

    getWorldView(): WorldView {
        return this.worldView;
    }
}

/** A scene is there, before its objects spawn: the main world's after a login, or a boat's. */
export class WorldViewLoaded extends WorldViewEvent {}
/** A scene goes. Nothing in it despawns with an event of its own. */
export class WorldViewUnloaded extends WorldViewEvent {}

abstract class WorldEntityEvent {
    constructor(private readonly worldEntity: WorldEntity) {}

    getWorldEntity(): WorldEntity {
        return this.worldEntity;
    }
}

/** A boat is on the water: after its `WorldViewLoaded`, once the server has said where it lies. */
export class WorldEntitySpawned extends WorldEntityEvent {}
export class WorldEntityDespawned extends WorldEntityEvent {}
