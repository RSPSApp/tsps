import { GameObject } from './GameObject';

const tileKey = (x: number, y: number, z: number) => (z * 16384 + x) * 16384 + y;

/**
 * The world's removed objects: the array plugins push to and splice (it stays one), plus a lookup by tile. Every method that changes
 * the array marks the lookup stale, and the next `onTile` rebuilds it once, so RegionManager.mapObjectsAt, asked for each tile a route
 * search looks at, no longer filters the whole list per tile.
 */
export class RemovedObjectList extends Array<GameObject> {
    #byTile: Map<number, GameObject[]> | null = null;

    // splice, filter, map and slice return plain arrays, not lists of their own.
    static get [Symbol.species]() {
        return Array;
    }

    /** The removed objects standing on (x, y, z), in list order. */
    public onTile(x: number, y: number, z: number): GameObject[] {
        if (!this.#byTile) {
            const byTile = new Map<number, GameObject[]>();
            for (const object of this) {
                const at = object?.getLocation();
                if (!at) continue;
                const k = tileKey(at.getX(), at.getY(), at.getZ());
                const here = byTile.get(k);
                if (here) here.push(object);
                else byTile.set(k, [object]);
            }
            this.#byTile = byTile;
        }
        return this.#byTile.get(tileKey(x, y, z)) ?? [];
    }

    private changed(): void {
        this.#byTile = null;
    }

    public push(...items: GameObject[]): number { this.changed(); return super.push(...items); }
    public pop(): GameObject | undefined { this.changed(); return super.pop(); }
    public shift(): GameObject | undefined { this.changed(); return super.shift(); }
    public unshift(...items: GameObject[]): number { this.changed(); return super.unshift(...items); }
    public splice(start: number, deleteCount?: number, ...items: GameObject[]): GameObject[] {
        this.changed();
        return deleteCount === undefined ? super.splice(start) : super.splice(start, deleteCount, ...items);
    }
    public fill(value: GameObject, start?: number, end?: number): this { this.changed(); return super.fill(value, start, end); }
    public copyWithin(target: number, start: number, end?: number): this { this.changed(); return super.copyWithin(target, start, end); }
    public reverse(): GameObject[] { this.changed(); return super.reverse(); }
    public sort(compare?: (a: GameObject, b: GameObject) => number): this { this.changed(); return super.sort(compare); }
}
