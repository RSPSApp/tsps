import type { WorldEntity, WorldEntityConfig } from "@runelite/api/WorldEntity";
import type { WorldView } from "@runelite/api/WorldView";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { ClientState } from "../../game/ClientState";
import type { OsrsClient } from "../../game/OsrsClient";
import type { WorldEntity as EngineWorldEntity } from "../../game/worldview/WorldEntity";
import { actorsOf } from "./Actors";

/** Fine world units to a point in the main scene. */
const toLocal = (x: number, y: number): LocalPoint =>
    new LocalPoint(Math.round(x) - ClientState.baseX * 128, Math.round(y) - ClientState.baseY * 128);

class WorldEntityImpl implements WorldEntity {
    constructor(
        private readonly client: OsrsClient,
        private readonly entity: EngineWorldEntity,
    ) {}

    private type() {
        return this.client.worldEntityTypeLoader?.load(this.entity.configId);
    }

    /** The step it sails to, which is where it lies when it isn't sailing. */
    private get target() {
        return this.entity.pathSteps[0].position;
    }

    getWorldView(): WorldView {
        return actorsOf(this.client).worldView(this.entity.worldViewId);
    }

    getLocalLocation(): LocalPoint {
        return toLocal(this.entity.position.x, this.entity.position.z);
    }

    getOrientation(): number {
        return Math.round(this.entity.position.orientation) & 2047;
    }

    getTargetLocation(): LocalPoint {
        return toLocal(this.target.x, this.target.z);
    }

    getTargetOrientation(): number {
        return this.target.orientation & 2047;
    }

    transformToMainWorld(point: LocalPoint): LocalPoint {
        // As worldEntityMotion.ts places the deck: turned about its centre, which lies on the boat's position.
        const deck = this.getWorldView(), type = this.type();
        const x = point.x - this.entity.getFineBaseX(deck.getSizeX(), type?.baseXOffset ?? 0);
        const y = point.y - this.entity.getFineBaseY(deck.getSizeY(), type?.baseYOffset ?? 0);
        const angle = this.entity.position.orientation * Math.PI / 1024, sin = Math.sin(angle), cos = Math.cos(angle);
        return toLocal(this.entity.position.x + x * cos + y * sin, this.entity.position.z + y * cos - x * sin);
    }

    isHiddenForOverlap(): boolean {
        return this.entity.flattened;
    }

    getConfig(): WorldEntityConfig {
        const id = this.entity.configId, type = this.type();
        return {
            getId: () => id,
            getBoundsX: () => type?.boundsX ?? 0,
            getBoundsY: () => type?.boundsY ?? 0,
            getBoundsWidth: () => type?.boundsWidth ?? 0,
            getBoundsHeight: () => type?.boundsHeight ?? 0,
        };
    }

    getOwnerType(): number {
        return this.entity.drawMode;
    }
}

const wrappers = new WeakMap<EngineWorldEntity, WorldEntity>();

export function worldEntityOf(client: OsrsClient, entity: EngineWorldEntity): WorldEntity {
    let wrapper = wrappers.get(entity);
    if (!wrapper) wrappers.set(entity, wrapper = new WorldEntityImpl(client, entity));
    return wrapper;
}

/** The boats the server has placed, by world view id. */
export function placedBoats(client: OsrsClient): Map<number, EngineWorldEntity> {
    const boats = new Map<number, EngineWorldEntity>();
    for (const { id } of client.worldViewManager ?? []) {
        const entity = client.worldViewManager.getWorldEntity(id);
        if (entity?.hasPosition) boats.set(id, entity);
    }
    return boats;
}
