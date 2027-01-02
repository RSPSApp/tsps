import type { OsrsClient } from "../../game/OsrsClient";
import type { SceneLoc } from "../../game/scene/SceneGeometry";
import { hiddenLocKey } from "../../render/loc/hiddenLocs";

export const keyOf = ({ tileX, tileY, plane, id, shape, rotation }: SceneLoc): string => hiddenLocKey(tileX, tileY, plane, id, rotation << 6 | shape);

/** The objects plugins hide. The renderer builds the scenery around them again once a client tick at most. */
export class HiddenObjects {
    /** Taken out of the scene: a tile doesn't have them any more. */
    private readonly removed = new Map<string, SceneLoc>();
    /** Still on their tile, but not drawn. */
    private readonly undrawn = new Map<string, SceneLoc>();
    /** What the renderer leaves out. */
    private built: ReadonlyMap<string, SceneLoc> = new Map();
    private keys: ReadonlySet<string> = new Set();
    private changed = false;

    get hasUndrawn(): boolean {
        return this.undrawn.size > 0;
    }

    forRenderer(): ReadonlySet<string> {
        return this.keys;
    }

    isRemoved(loc: SceneLoc): boolean {
        return this.removed.size > 0 && this.removed.has(keyOf(loc));
    }

    remove(loc: SceneLoc): void {
        const key = keyOf(loc);
        this.removed.set(key, loc);
        // Nobody is asked about it any more.
        this.undrawn.delete(key);
        this.changed = true;
    }

    setDrawn(loc: SceneLoc, isDrawn: boolean): void {
        const key = keyOf(loc);
        if (this.undrawn.has(key) !== isDrawn) return;
        if (isDrawn) this.undrawn.delete(key);
        else this.undrawn.set(key, loc);
        this.changed = true;
    }

    /** It went, so one like it that comes there later is another object. */
    forget(loc: SceneLoc): void {
        const key = keyOf(loc);
        if (this.removed.delete(key)) this.changed = true;
        if (this.undrawn.delete(key)) this.changed = true;
    }

    /** Forgets all that `keep` doesn't want. */
    clear(keep: (loc: SceneLoc) => boolean): void {
        for (const loc of [...this.removed.values(), ...this.undrawn.values()]) if (!keep(loc)) this.forget(loc);
    }

    /** Has the renderer build what changed since the last time. */
    apply(client: OsrsClient): void {
        if (!this.changed) return;
        this.changed = false;
        const before = this.built, now = new Map([...this.removed, ...this.undrawn]);
        this.built = now;
        this.keys = new Set(now.keys());
        for (const [key, loc] of [...before, ...now]) {
            if (before.has(key) !== now.has(key)) client.renderer?.reloadLoc({ x: loc.tileX, y: loc.tileY }, loc.id);
        }
    }
}
