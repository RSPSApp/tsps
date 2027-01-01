import type { Tile } from "../Tile";
import type { DecorativeObject, GameObject, GroundObject, TileObject, WallObject } from "../TileObject";

abstract class ObjectEvent<T extends TileObject> {
    constructor(
        private readonly tile: Tile,
        protected readonly object: T,
    ) {}

    /** The object's tile; a larger object's is its south-west one. */
    getTile(): Tile {
        return this.tile;
    }
}

abstract class GameObjectEvent extends ObjectEvent<GameObject> {
    getGameObject(): GameObject {
        return this.object;
    }
}

abstract class WallObjectEvent extends ObjectEvent<WallObject> {
    getWallObject(): WallObject {
        return this.object;
    }
}

abstract class DecorativeObjectEvent extends ObjectEvent<DecorativeObject> {
    getDecorativeObject(): DecorativeObject {
        return this.object;
    }
}

abstract class GroundObjectEvent extends ObjectEvent<GroundObject> {
    getGroundObject(): GroundObject {
        return this.object;
    }
}

export class GameObjectSpawned extends GameObjectEvent {}
export class GameObjectDespawned extends GameObjectEvent {}
export class WallObjectSpawned extends WallObjectEvent {}
export class WallObjectDespawned extends WallObjectEvent {}
export class DecorativeObjectSpawned extends DecorativeObjectEvent {}
export class DecorativeObjectDespawned extends DecorativeObjectEvent {}
export class GroundObjectSpawned extends GroundObjectEvent {}
export class GroundObjectDespawned extends GroundObjectEvent {}
