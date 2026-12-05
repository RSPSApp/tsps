import { Region } from '../../../collision/Region';
import type { Entity } from '../../../entity/Entity';
import { Mobile } from '../../../entity/impl/Mobile';
import type { Player } from '../../../entity/impl/player/Player';
import { RegionManager } from '../../../collision/RegionManager';
import { getWorldMapRegion } from '../../../collision/TemplateRegionData';
import { GameObject } from '../../../entity/impl/object/GameObject';
import { MapObjects } from '../../../entity/impl/object/MapObjects';
import { TaskManager } from '../../../task/TaskManager';
import { CountdownTask } from '../../../task/impl/CountdownTask';
import { Boundary } from '../../Boundary';
import { Location } from '../../Location';
import type { Area } from '../Area';
import { PrivateArea } from './PrivateArea';

/** Shares the map's coordinates and cache terrain. Actors, floor items and loc changes belong to this phase. */
export abstract class PhasedMapArea extends PrivateArea {
    private readonly regions = new Map<number, Region>();
    private readonly readyRegions = new Set<number>();
    private readonly locs = new Map<number, GameObject[]>();
    private readonly removedLocs = new WeakSet<GameObject>();
    private loading = false;

    constructor() {
        super([0, 1, 2, 3].map(plane => new Boundary(0, 16383, 0, 16383, plane)));
    }

    public override allowsAreaEntry(_entity: Entity): boolean {
        return !this.isDestroyed();
    }

    public override allowsAreaExit(entity: Entity): boolean {
        // Even a disconnected player can remain registered while combat logout is pending.
        return !(entity instanceof Mobile && entity.isPlayer() && entity.isRegistered());
    }

    public override onAreaEntryRefused(character: Mobile, destination: Area): void {
        if (destination === this || !(destination instanceof PrivateArea) || this.allowsAreaExit(character)) return;

        // Instance setup may keep attaching resources after enter() returns. Keep both areas
        // intact until setup finishes, independently of tasks bound to either area or the player.
        TaskManager.submit(new CountdownTask(undefined, 1, () => {
            try {
                if (!destination.isDestroyed() && destination.getPlayers().length === 0 &&
                    !destination.entities.some(entity => entity instanceof Mobile && entity.isPlayer() && entity.getArea() === destination)) {
                    TaskManager.cancelTasks(destination);
                    destination.destroy();
                }
            } finally {
                if (character.getArea() === this && !this.allowsAreaExit(character)) this.leave(character, false);
            }
        }));
    }

    public override leave(character: Mobile, logout: boolean): void {
        if (character.getArea() === this && !this.allowsAreaExit(character)) {
            this.destroy();
            return;
        }
        super.leave(character, logout);
    }

    public override isolatesWorldInteractions(): boolean {
        return true;
    }

    public override getTemplateObjects(location: Location): GameObject[] {
        if (this.isDestroyed()) return [];
        this.loadRegion(RegionManager.regionIdForTile(location.getX(), location.getY()));
        return this.locs.get(this.tileKey(location))?.slice() ?? [];
    }

    public override removeTemplateObject(object: GameObject): void {
        const locs = this.locs.get(this.tileKey(object.getLocation()));
        const index = locs?.indexOf(object) ?? -1;
        if (index < 0 || !locs) return;
        locs.splice(index, 1);
        this.removedLocs.add(object);
    }

    public override restoreTemplateObject(object: GameObject): void {
        if (this.removedLocs.delete(object)) this.addLoc(object);
        // Once registered as a runtime loc it also needs disposal with the other spawned entities.
        if (this.locs.get(this.tileKey(object.getLocation()))?.includes(object)) this.add(object);
    }

    public override hasClip(_location: Location): boolean {
        return true;
    }

    public override getClip(location: Location): number {
        const x = location.getX(), y = location.getY();
        if (this.isDestroyed() || x < 0 || x > 16383 || y < 0 || y > 16383) return 0;
        const regionId = RegionManager.regionIdForTile(x, y);
        if (!this.loading && !this.readyRegions.has(regionId)) {
            // A wall or multi-tile loc anchored in a neighbouring square can clip this tile.
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    const regionX = (x >> 6) + dx, regionY = (y >> 6) + dy;
                    if (regionX >= 0 && regionX <= 255 && regionY >= 0 && regionY <= 255) {
                        this.loadRegion((regionX << 8) | regionY);
                    }
                }
            }
            this.readyRegions.add(regionId);
        }
        return this.region(regionId).getClip(x, y, location.getZ());
    }

    public override setClip(location: Location, mask: number): void {
        if (this.isDestroyed()) return;
        const x = location.getX(), y = location.getY(), plane = location.getZ();
        if (x < 0 || x > 16383 || y < 0 || y > 16383) return;
        const region = this.region(RegionManager.regionIdForTile(x, y));
        region.removeClip(x, y, plane, -1);
        if (mask) region.addClip(x, y, plane, mask);
    }

    public override destroy(): void {
        if (this.isDestroyed()) return;
        const players = new Set<Player>(this.getPlayers());
        for (const entity of this.entities) {
            if (entity instanceof Mobile && entity.isPlayer()) players.add(entity.getAsPlayer());
        }
        try {
            super.destroy();
            this.regions.clear();
            this.readyRegions.clear();
            this.locs.clear();
        } finally {
            // Keep the phase identity until World removes the player and calls leave on logout.
            for (const player of players) {
                if (player.getArea() === this && player.isRegistered()) player.requestLogout();
            }
        }
    }

    private region(id: number): Region {
        let region = this.regions.get(id);
        if (!region) this.regions.set(id, region = new Region(id, -1, -1));
        return region;
    }

    private tileKey(location: Location): number {
        return MapObjects.getHash(location.getX(), location.getY(), location.getZ());
    }

    private addLoc(object: GameObject): void {
        const key = this.tileKey(object.getLocation());
        const locs = this.locs.get(key);
        if (locs) locs.push(object);
        else this.locs.set(key, [object]);
    }

    private loadRegion(id: number): void {
        const region = this.region(id);
        if (region.isLoaded()) return;
        const data = getWorldMapRegion(id);
        region.setLoaded(true);
        if (!data) return;
        const baseX = (id >> 8) * 64, baseY = (id & 255) * 64;
        const bridge = (tile: number) => (data.settings[4096 | tile] & 2) !== 0;
        for (let tile = 0; tile < 4096; tile++) {
            const x = baseX + (tile >> 6), y = baseY + (tile & 63);
            const offset = bridge(tile) ? 1 : 0;
            for (let plane = offset; plane < 4; plane++) {
                if (data.settings[(plane << 12) | tile] & 1) {
                    region.addClip(x, y, plane - offset, RegionManager.BLOCKED_TILE);
                }
            }
        }
        this.loading = true;
        try {
            for (const chunk of data.chunks) {
                for (const loc of chunk) {
                    const z = loc.plane - (bridge((loc.localX << 6) | loc.localY) ? 1 : 0);
                    if (z < 0) continue;
                    const location = new Location(baseX + loc.localX, baseY + loc.localY, z);
                    const object = new GameObject(loc.id, location, loc.type, loc.face, this).markBaseMap();
                    // As with template locs, keep cache scenery outside the spawned-entity list.
                    this.detach(object);
                    this.addLoc(object);
                    RegionManager.addObjectClipping(object);
                }
            }
        } finally {
            this.loading = false;
        }
    }
}
