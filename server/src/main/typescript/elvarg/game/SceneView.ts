import type { Mobile } from "./entity/impl/Mobile";
import type { Player } from "./entity/impl/player/Player";
import type { Entity } from "./entity/Entity";
import type { GameObject } from "./entity/impl/object/GameObject";

/** A spatial view may mix shared scenery with a private scene without sharing interactions. */
export interface SceneViewPolicy {
    visiblePlanes?(viewer: Mobile): readonly number[] | undefined;
    actorVisible(viewer: Mobile, target: Mobile): boolean | undefined;
    objectVisible(viewer: Player, object: GameObject): boolean | undefined;
    canInteract(viewer: Mobile, target: Entity): boolean | undefined;
}

export class SceneView {
    private static policies = new Set<SceneViewPolicy>();

    static registerPolicy(policy: SceneViewPolicy): () => void {
        this.policies.add(policy);
        return () => this.policies.delete(policy);
    }

    static visiblePlanes(viewer: Mobile): readonly number[] | undefined {
        for (const policy of this.policies) {
            const planes = policy.visiblePlanes?.(viewer);
            if (planes !== undefined) return planes;
        }
        return undefined;
    }

    static actorVisible(viewer: Mobile, target: Mobile, fallback: boolean): boolean {
        for (const policy of this.policies) {
            const answer = policy.actorVisible(viewer, target);
            if (answer !== undefined) return answer;
        }
        return fallback;
    }

    static objectVisible(viewer: Player, object: GameObject, fallback: boolean): boolean {
        for (const policy of this.policies) {
            const answer = policy.objectVisible(viewer, object);
            if (answer !== undefined) return answer;
        }
        return fallback;
    }

    static canInteract(viewer: Mobile, target: Entity): boolean {
        for (const policy of this.policies) {
            if (policy.canInteract(viewer, target) === false) return false;
        }
        return true;
    }
}
