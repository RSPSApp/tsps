import { mapEditFiles } from "../../util/MapEditFiles";
import { ObjectDefinition } from '../definition/ObjectDefinition'
import type { Mobile } from '../entity/impl/Mobile'
import { GameObject } from '../entity/impl/object/GameObject'
import { MapObjects } from '../entity/impl/object/MapObjects'
import { ObjectManager } from '../entity/impl/object/ObjectManager'
import { World } from '../World'
import { Direction } from '../model/Direction'
import { Location } from '../model/Location'
import { PrivateArea } from '../model/areas/impl/PrivateArea'
import { Buffer } from './Buffer'
import { Region } from './Region'
import * as fs from "fs";
import { PluginManager } from "../../plugins/PluginManager";
import { MapRegionReplacementManager } from "./MapRegionReplacementManager";
import { NativeClientMap } from "./NativeClientMap";
import { CacheMaps } from "../cache/CacheMaps";
import { CachePipeline } from "../cache/CachePipeline";
import { isWaterOverlayId } from "../cache/TerrainWater";

export class RegionManager {
    public static PROJECTILE_NORTH_WEST_BLOCKED = 0x200;
    public static PROJECTILE_NORTH_BLOCKED = 0x400;
    public static PROJECTILE_NORTH_EAST_BLOCKED = 0x800;
    public static PROJECTILE_EAST_BLOCKED = 0x1000;
    public static PROJECTILE_SOUTH_EAST_BLOCKED = 0x2000;
    public static PROJECTILE_SOUTH_BLOCKED = 0x4000;
    public static PROJECTILE_SOUTH_WEST_BLOCKED = 0x8000;
    public static PROJECTILE_WEST_BLOCKED = 0x10000;
    public static PROJECTILE_TILE_BLOCKED = 0x20000;
    public static UNKNOWN = 0x80000;
    public static BLOCKED_TILE = 0x200000;
    public static UNLOADED_TILE = 0x1000000;
    public static OCEAN_TILE = 2097152;
    /**
     * The flags that fill a tile for walking, as blocked() reads them: a solid loc (0x100), a
     * blocking floor decoration (0x40000), UNKNOWN, BLOCKED_TILE and UNLOADED_TILE. Plugins
     * testing whether a tile can be stood on use this rather than their own copy.
     */
    public static BLOCKED_MASK = 0x12c0100;

    public static regions: Map<number, Region> = new Map<number, Region>();
    private static loadingRegions: Set<number> = new Set<number>();
    private static mapLoadRevision = 0;
    /** While a reloaded region takes back what its neighbours put on its tiles: the one region whose tiles may be flagged, else -1. */
    private static clipOnlyRegion = -1;
    /** Per region: map objects its latest load placed that replayWorldObjects then took out again. */
    private static loadRemovals: Map<number, GameObject[]> = new Map<number, GameObject[]>();

    public static init(): void {
        ObjectDefinition.init();
        // Indexing again drops every loaded region, so take their map objects out as reloadRegion
        // does: the next load adds them again, and kept ones would pile up as duplicates.
        for (const region of RegionManager.regions.values()) {
            if (region.isLoaded() || RegionManager.loadingRegions.has(region.getRegionId())) {
                RegionManager.clearRegionMapObjects(region.getRegionId());
            }
        }
        RegionManager.loadingRegions.clear();
        RegionManager.loadRemovals.clear();
        RegionManager.regions.clear();
        for (const regionId of CacheMaps.getRegionIds()) {
            const files = CacheMaps.getArchiveIds(regionId)!;
            RegionManager.regions.set(regionId, new Region(regionId, files.terrainFile, files.objectFile));
        }
        {
            const files = mapEditFiles.regionFiles();
            // A region may only carry one replacement file. A full .pack carries objects,
            // a .terrain.dat does not, and applying both would leave the last one's view:
            // a .terrain.dat after a .pack would drop the pack's replaced objects. The
            // .pack wins, matching how the editor writes them.
            const packRegions = new Set(
                files.map(({ name }) => /^(\d+)\.pack$/.exec(name)).filter(Boolean).map((m) => Number(m![1]))
            );
            for (const { name, file: filePath } of files) {
                const packMatch = /^(\d+)\.pack$/.exec(name);
                const terrainMatch = /^(\d+)\.terrain\.dat$/.exec(name);
                if (!packMatch && !terrainMatch) continue;
                if (terrainMatch && packRegions.has(Number(terrainMatch[1]))) {
                    console.warn(
                        `[collision] ignoring ${name}: region ${terrainMatch[1]} already has a .pack`
                    );
                    continue;
                }
                try {
                    if (packMatch) {
                        const regionId = Number(packMatch[1]);
                        MapRegionReplacementManager.replaceMapRegion(regionId, filePath);
                        RegionManager.registerReplacementRegion(regionId);
                    } else {
                        MapRegionReplacementManager.replaceMapRegionTerrain(
                            Number(terrainMatch![1]), new Uint8Array(fs.readFileSync(filePath)), filePath);
                    }
                } catch (err) {
                    console.warn(
                        `[collision] skipping region replacement (falling back to cache region): ${filePath}`,
                        (err as Error)?.message ?? err
                    );
                }
            }
        }
        console.debug(`[collision] indexed ${RegionManager.regions.size} cache regions`);
    }

    public static getRegionid(regionId: number): Region | undefined {
        return this.regions.get(regionId);
    }

    public static registerReplacementRegion(regionId: number): void {
        if (this.regions.has(regionId) || !MapRegionReplacementManager.getReplacementMapData(regionId)) return;
        const archive = CacheMaps.getArchiveIds(regionId);
        this.regions.set(regionId, new Region(regionId, archive?.terrainFile ?? -1, archive?.objectFile ?? -1));
    }

    /** Discard the collision index for an unused square whose replacement was removed. */
    public static unregisterEmptyReplacementRegion(regionId: number): void {
        if (MapRegionReplacementManager.getReplacementMapData(regionId) || CacheMaps.getArchiveIds(regionId)) return;
        this.clearRegionMapObjects(regionId);
        this.loadingRegions.delete(regionId);
        this.regions.delete(regionId);
    }

    public static regionIdForTile(x: number, y: number): number {
        return ((x >> 6) << 8) + (y >> 6);
    }

    public static getMapLoadRevision(): number {
        return RegionManager.mapLoadRevision;
    }

    public static getRegion(x: number, y: number): Region | undefined {
        const regionId = RegionManager.regionIdForTile(x, y);
        if (RegionManager.loadingRegions.size === 0) {
            RegionManager.loadMapFiles(x, y);
        }
        return RegionManager.getRegionid(regionId);
    }

    /** Whether the map draws a floor on the tile (Region.hasFloor): false only for open air on an upper floor. */
    public static hasFloor(x: number, y: number, z: number): boolean {
        if (z === 0) return true;
        RegionManager.getClipping(x, y, z, null);
        return RegionManager.getRegion(x, y)?.hasFloor(x, y, z) !== false;
    }

    public static isWater(position: Location): boolean {
        return RegionManager.getRegion(position.getX(), position.getY())
            ?.isWater(position.getX(), position.getY(), position.getZ()) === true;
    }
    private static addClippingForVariableObject(x: number, y: number, height: number, type: number, direction: number, tall: boolean, privateArea: PrivateArea) {
        if (type == 0) {
            if (direction == 0) {
                this.addClipping(x, y, height, 128, privateArea);
                this.addClipping(x - 1, y, height, 8, privateArea);
            } else if (direction == 1) {
                this.addClipping(x, y, height, 2, privateArea);
                this.addClipping(x, y + 1, height, 32, privateArea);
            } else if (direction == 2) {
                this.addClipping(x, y, height, 8, privateArea);
                this.addClipping(x + 1, y, height, 128, privateArea);
            } else if (direction == 3) {
                this.addClipping(x, y, height, 32, privateArea);
                this.addClipping(x, y - 1, height, 2, privateArea);
            }
        } else if (type == 1 || type == 3) {
            if (direction == 0) {
                this.addClipping(x, y, height, 1, privateArea);
                this.addClipping(x - 1, y + 1, height, 16, privateArea);
            } else if (direction == 1) {
                this.addClipping(x, y, height, 4, privateArea);
                this.addClipping(x + 1, y + 1, height, 64, privateArea);
            } else if (direction == 2) {
                this.addClipping(x, y, height, 16, privateArea);
                this.addClipping(x + 1, y - 1, height, 1, privateArea);
            } else if (direction == 3) {
                this.addClipping(x, y, height, 64, privateArea);
                this.addClipping(x - 1, y - 1, height, 4, privateArea);
            }
        } else if (type == 2) {
            if (direction == 0) {
                this.addClipping(x, y, height, 130, privateArea);
                this.addClipping(x - 1, y, height, 8, privateArea);
                this.addClipping(x, y + 1, height, 32, privateArea);
            } else if (direction == 1) {
                this.addClipping(x, y, height, 10, privateArea);
                this.addClipping(x, y + 1, height, 32, privateArea);
                this.addClipping(x + 1, y, height, 128, privateArea);
            } else if (direction == 2) {
                this.addClipping(x, y, height, 40, privateArea);
                this.addClipping(x + 1, y, height, 128, privateArea);
                this.addClipping(x, y - 1, height, 2, privateArea);
            } else if (direction == 3) {
                this.addClipping(x, y, height, 160, privateArea);
                this.addClipping(x, y - 1, height, 2, privateArea);
                this.addClipping(x - 1, y, height, 8, privateArea);
            }
        }
        if (tall) {
            // If an object is tall, it blocks projectiles too
            if (type == 0) {
                if (direction == 0) {
                    this.addClipping(x, y, height, 65536, privateArea);
                    this.addClipping(x - 1, y, height, 4096, privateArea);
                } else if (direction == 1) {
                    this.addClipping(x, y, height, 1024, privateArea);
                    this.addClipping(x, y + 1, height, 16384, privateArea);
                } else if (direction == 2) {
                    this.addClipping(x, y, height, 4096, privateArea);
                    this.addClipping(x + 1, y, height, 65536, privateArea);
                } else if (direction == 3) {
                    this.addClipping(x, y, height, 16384, privateArea);
                    this.addClipping(x, y - 1, height, 1024, privateArea);
                }
            } else if (type == 1 || type == 3) {
                if (direction == 0) {
                    this.addClipping(x, y, height, 512, privateArea);
                    this.addClipping(x - 1, y + 1, height, 8192, privateArea);
                } else if (direction == 1) {
                    this.addClipping(x, y, height, 2048, privateArea);
                    this.addClipping(x + 1, y + 1, height, 32768, privateArea);
                } else if (direction == 2) {
                    this.addClipping(x, y, height, 8192, privateArea);
                    this.addClipping(x + 1, y - 1, height, 512, privateArea);
                } else if (direction == 3) {
                    this.addClipping(x, y, height, 32768, privateArea);
                    this.addClipping(x - 1, y - 1, height, 2048, privateArea);
                }
            } else if (type == 2) {
                if (direction == 0) {
                    this.addClipping(x, y, height, 66560, privateArea);
                    this.addClipping(x - 1, y, height, 4096, privateArea);
                    this.addClipping(x, y + 1, height, 16384, privateArea);
                } else if (direction == 1) {
                    this.addClipping(x, y, height, 5120, privateArea);
                    this.addClipping(x, y + 1, height, 16384, privateArea);
                    this.addClipping(x + 1, y, height, 65536, privateArea);
                } else if (direction == 2) {
                    this.addClipping(x, y, height, 20480, privateArea);
                    this.addClipping(x + 1, y, height, 65536, privateArea);
                    this.addClipping(x, y - 1, height, 1024, privateArea);
                } else if (direction == 3) {
                    this.addClipping(x, y, height, 81920, privateArea);
                    this.addClipping(x, y - 1, height, 1024, privateArea);
                    this.addClipping(x - 1, y, height, 4096, privateArea);
                }
            }
        }
    }
    public static removeClippingForVariableObject(x: number, y: number, height: number, type: number, direction: number, tall: boolean, privateArea: PrivateArea) {
        if (type == 0) {
            if (direction == 0) {
                RegionManager.removeClipping(x, y, height, 128, privateArea);
                RegionManager.removeClipping(x - 1, y, height, 8, privateArea);
            } else if (direction == 1) {
                RegionManager.removeClipping(x, y, height, 2, privateArea);
                RegionManager.removeClipping(x, y + 1, height, 32, privateArea);
            } else if (direction == 2) {
                RegionManager.removeClipping(x, y, height, 8, privateArea);
                RegionManager.removeClipping(x + 1, y, height, 128, privateArea);
            } else if (direction == 3) {
                RegionManager.removeClipping(x, y, height, 32, privateArea);
                RegionManager.removeClipping(x, y - 1, height, 2, privateArea);
            }
        } else if (type == 1 || type == 3) {
            if (direction == 0) {
                RegionManager.removeClipping(x, y, height, 1, privateArea);
                RegionManager.removeClipping(x - 1, y + 1, height, 16, privateArea);
            } else if (direction == 1) {
                RegionManager.removeClipping(x, y, height, 4, privateArea);
                RegionManager.removeClipping(x + 1, y + 1, height, 64, privateArea);
            } else if (direction == 2) {
                RegionManager.removeClipping(x, y, height, 16, privateArea);
                RegionManager.removeClipping(x + 1, y - 1, height, 1, privateArea);
            } else if (direction == 3) {
                RegionManager.removeClipping(x, y, height, 64, privateArea);
                RegionManager.removeClipping(x - 1, y - 1, height, 4, privateArea);
            }
        } else if (type == 2) {
            if (direction == 0) {
                RegionManager.removeClipping(x, y, height, 130, privateArea);
                RegionManager.removeClipping(x - 1, y, height, 8, privateArea);
                RegionManager.removeClipping(x, y + 1, height, 32, privateArea);
            } else if (direction == 1) {
                RegionManager.removeClipping(x, y, height, 10, privateArea);
                RegionManager.removeClipping(x, y + 1, height, 32, privateArea);
                RegionManager.removeClipping(x + 1, y, height, 128, privateArea);
            } else if (direction == 2) {
                RegionManager.removeClipping(x, y, height, 40, privateArea);
                RegionManager.removeClipping(x + 1, y, height, 128, privateArea);
                RegionManager.removeClipping(x, y - 1, height, 2, privateArea);
            } else if (direction == 3) {
                RegionManager.removeClipping(x, y, height, 160, privateArea);
                RegionManager.removeClipping(x, y - 1, height, 2, privateArea);
                RegionManager.removeClipping(x - 1, y, height, 8, privateArea);
            }
        }

        if (tall) {
            // If an object is tall, it blocks projectiles too
            if (type === 0) {
                if (direction === 0) {
                    RegionManager.removeClipping(x, y, height, 65536, privateArea);
                    RegionManager.removeClipping(x - 1, y, height, 4096, privateArea);
                } else if (direction === 1) {
                    RegionManager.removeClipping(x, y, height, 1024, privateArea);
                    RegionManager.removeClipping(x, y + 1, height, 16384, privateArea);
                } else if (direction === 2) {
                    RegionManager.removeClipping(x, y, height, 4096, privateArea);
                    RegionManager.removeClipping(x + 1, y, height, 65536, privateArea);
                } else if (direction === 3) {
                    RegionManager.removeClipping(x, y, height, 16384, privateArea);
                    RegionManager.removeClipping(x, y - 1, height, 1024, privateArea);
                }
            }
        }
        if (type == 1 || type == 3) {
            if (direction == 0) {
                RegionManager.removeClipping(x, y, height, 512, privateArea);
                RegionManager.removeClipping(x - 1, y + 1, height, 8192, privateArea);
            } else if (direction == 1) {
                RegionManager.removeClipping(x, y, height, 2048, privateArea);
                RegionManager.removeClipping(x + 1, y + 1, height, 32768, privateArea);
            } else if (direction == 2) {
                RegionManager.removeClipping(x, y, height, 8192, privateArea);
                RegionManager.removeClipping(x + 1, y - 1, height, 512, privateArea);
            } else if (direction == 3) {
                RegionManager.removeClipping(x, y, height, 32768, privateArea);
                RegionManager.removeClipping(x - 1, y - 1, height, 2048, privateArea);
            }
        } else if (type == 2) {
            if (direction == 0) {
                RegionManager.removeClipping(x, y, height, 66560, privateArea);
                RegionManager.removeClipping(x - 1, y, height, 4096, privateArea);
                RegionManager.removeClipping(x, y + 1, height, 16384, privateArea);
            } else if (direction == 1) {
                RegionManager.removeClipping(x, y, height, 5120, privateArea);
                RegionManager.removeClipping(x, y + 1, height, 16384, privateArea);
                RegionManager.removeClipping(x + 1, y, height, 65536, privateArea);
            } else if (direction == 2) {
                RegionManager.removeClipping(x, y, height, 20480, privateArea);
                RegionManager.removeClipping(x + 1, y, height, 65536, privateArea);
                RegionManager.removeClipping(x, y - 1, height, 1024, privateArea);
            } else if (direction == 3) {
                RegionManager.removeClipping(x, y, height, 81920, privateArea);
                RegionManager.removeClipping(x, y - 1, height, 1024, privateArea);
                RegionManager.removeClipping(x - 1, y, height, 4096, privateArea);
            }
        }
    }
    private static addClippingForSolidObject(x: number, y: number, height: number, xLength: number, yLength: number, flag: boolean, privateArea: PrivateArea): void {
        let clipping: number = 256;
        if (flag) {
            clipping += 0x20000;
        }
        for (let i = x; i < x + xLength; i++) {
            for (let i2 = y; i2 < y + yLength; i2++) {
                this.addClipping(i, i2, height, clipping, privateArea);
            }
        }
    }

    private static removeClippingForSolidObject(x: number, y: number, height: number, xLength: number, yLength: number, flag: boolean, privateArea: PrivateArea): void {
        let clipping: number = 256;
        if (flag) {
            clipping += 0x20000;
        }

        for (let x_ = x; x_ < x + xLength; x_++) {
            for (let y_ = y; y_ < y + yLength; y_++) {
                this.removeClipping(x_, y_, height, clipping, privateArea);
            }
        }
    }

    public static addObject(objectId: number, x: number, y: number, height: number, type: number, direction: number) {
        if (objectId === -1) {
            MapObjects.clear(new Location(x, y, height), type);
        } else {
            MapObjects.mapObjects.addPacked(objectId, x, y, height, type, direction);
            RegionManager.addClippingFor(objectId, x, y, height, type, direction, null);
        }
    }
    private static applyObjectFootprint(object: GameObject, definition: ObjectDefinition, remove: boolean): boolean {
        const footprint = object.getClippingFootprint();
        if (!footprint) return false;
        const type = object.getType();
        const mask = type === 22
            ? (definition.isClippedDecoration() ? 0x40000 : 0)
            : (definition.isSolid() ? 0x100 | (definition.isImpenetrable() ? 0x20000 : 0) : 0);
        if (mask) for (const [x, y] of footprint) {
            const plane = object.getLocation().getZ();
            if (remove) this.removeClipping(x, y, plane, mask, object.getPrivateArea());
            else this.addClipping(x, y, plane, mask, object.getPrivateArea());
        }
        return true;
    }

    public static addObjectClipping(object: GameObject) {
        if (object.getClippingFootprint()) {
            const def = ObjectDefinition.forId(object.getId());
            if (def) this.applyObjectFootprint(object, def, false);
            return;
        }
        const location = object.getLocation();
        RegionManager.addClippingFor(object.getId(), location.getX(), location.getY(), location.getZ(),
            object.getType(), object.getFace(), object.getPrivateArea());
    }

    private static addClippingFor(id: number, x: number, y: number, height: number, type: number, direction: number, privateArea: PrivateArea | null) {
        if (id === -1) {
            this.removeClipping(x, y, height, 0x000000, privateArea);
            return;
        }

        const def: ObjectDefinition = ObjectDefinition.forId(id);
        if (!def) {
            return;
        }

        let xLength: number;
        let yLength: number;
        if (direction !== 1 && direction !== 3) {
            xLength = def.getSizeX();
            yLength = def.getSizeY();
        } else {
            yLength = def.getSizeX();
            xLength = def.getSizeY();
        }

        if (type === 22) {
            if (def.isClippedDecoration()) {
                RegionManager.addClipping(x, y, height, 0x40000, privateArea);
            }
        } else if (type >= 9 && type <= 11) {
            if (def.isSolid()) {
                RegionManager.addClippingForSolidObject(x, y, height, xLength, yLength, def.isImpenetrable(), privateArea);
            }
        } else if (type >= 0 && type <= 3) {
            if (def.isSolid()) {
                RegionManager.addClippingForVariableObject(x, y, height, type, direction, def.isImpenetrable(), privateArea);
            }
        }
    }
    public static removeObjectClipping(object: GameObject) {
        const x = object.getLocation().getX();
        const y = object.getLocation().getY();
        const height = object.getLocation().getZ();
        const type = object.getType();
        const direction = object.getFace();

        if (object.getId() === -1) {
            this.removeClipping(x, y, height, 0x000000, object.getPrivateArea());
            return;
        }

        const def = object.getDefinition();
        if (!def) {
            return;
        }
        if (this.applyObjectFootprint(object, def, true)) return;
        let xLength: number;
        let yLength: number;
        if (direction !== 1 && direction !== 3) {
            xLength = def.getSizeX();
            yLength = def.getSizeY();
        } else {
            yLength = def.getSizeX();
            xLength = def.getSizeY();
        }

        if (type === 22) {
            if (def.isClippedDecoration()) {
                this.removeClipping(x, y, height, 0x40000, object.getPrivateArea());
            }
        } else if (type >= 9 && type <= 11) {
            if (def.isSolid()) {
                this.removeClippingForSolidObject(x, y, height, xLength, yLength, def.isImpenetrable(), object.getPrivateArea());
            }
        } else if (type >= 0 && type <= 3) {
            if (def.isSolid()) {
                RegionManager.removeClippingForVariableObject(x, y, height, type, direction, def.isImpenetrable(), object.getPrivateArea());
            }
        }
    }

    /**
     * Runs `remove`, which takes a spawned wall (an open door leaf) away, and restores the walls beside it. A tile
     * edge has one flag however many walls are on it, so the leaf's removal clears the flag of a map wall it rests
     * against, on its own tile or the next one. What still stands there gets back the flags that were set before
     * the removal; no other flag is added.
     */
    public static keepWallsStanding(spawned: GameObject, remove: () => void): void {
        const at = spawned.getLocation();
        const area = spawned.getPrivateArea();
        const [x, y, z] = [at.getX(), at.getY(), at.getZ()];
        // A wall clips its own tile and the ones beside it, and so do the walls standing around it.
        const before: number[] = [];
        for (let dx = -2; dx <= 2; dx++) {
            for (let dy = -2; dy <= 2; dy++) before.push(RegionManager.getClipping(x + dx, y + dy, z, area));
        }
        remove();
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (const wall of RegionManager.wallsStandingAt(x + dx, y + dy, z, area)) {
                    if (wall === spawned) continue;
                    RegionManager.addClippingFor(wall.getId(), x + dx, y + dy, z, wall.getType(), wall.getFace(), area);
                }
            }
        }
        let index = 0;
        for (let dx = -2; dx <= 2; dx++) {
            for (let dy = -2; dy <= 2; dy++) {
                const added = RegionManager.getClipping(x + dx, y + dy, z, area) & ~before[index++];
                if (added) RegionManager.removeClipping(x + dx, y + dy, z, added, area);
            }
        }
    }

    /** The walls of a tile in the shared world, or in an instance: without the map's own ones it has taken away. */
    private static wallsStandingAt(x: number, y: number, z: number, area: PrivateArea | null): GameObject[] {
        if (!area) return (MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []).filter((object) => object.getType() <= 3);
        const taken = World.getRemovedObjects().onTile(x, y, z).filter((object) => object.getPrivateArea() === area);
        return MapObjects.getObjectsAt(new Location(x, y, z), area).filter((object) => object.getType() <= 3 && !object.getOwner()
            && (object.getPrivateArea() === area || !taken.some((gone) => gone.getId() === object.getId()
                && gone.getType() === object.getType() && gone.getFace() === object.getFace())));
    }

    private static applyPrivateClipping(privateArea: PrivateArea | null, fn: (clipArea: PrivateArea) => void) {
        if (!privateArea) {
            return false;
        }
        if (typeof privateArea.getClip !== "function") {
            return false;
        }
        fn(privateArea);
        return true;
    }

    public static addClipping(x: number, y: number, height: number, shift: number, privateArea: PrivateArea | null, region?: Region) {
        if (RegionManager.applyPrivateClipping(privateArea, (area) => {
            const location = new Location(x, y, height);
            const current = area.hasClip(location)
                ? area.getClip(location)
                : (region ?? RegionManager.getRegion(x, y))?.getClip(x, y, height) ?? 0;
            area.setClip(location, current | shift);
        })) {
            return;
        }
        if (RegionManager.clipOnlyRegion >= 0 && RegionManager.regionIdForTile(x, y) !== RegionManager.clipOnlyRegion) return;
        const r = region ?? RegionManager.getRegion(x, y);
        if (r) {
            r.addClip(x, y, height, shift);
        }
    }

    public static removeClipping(x: number, y: number, height: number, shift: number, privateArea: PrivateArea) {
        if (RegionManager.applyPrivateClipping(privateArea, (area) => {
            const location = new Location(x, y, height);
            const current = area.hasClip(location)
                ? area.getClip(location)
                : RegionManager.getRegion(x, y)?.getClip(x, y, height) ?? 0;
            area.setClip(location, current & ~shift);
        })) {
            return;
        }
        const r = RegionManager.getRegion(x, y);
        if (r) {
            r.removeClip(x, y, height, shift);
        }
    }

    public static getClipping(x: number, y: number, height: number, privateArea: PrivateArea | null) {
        if (
            privateArea &&
            typeof privateArea.getClip === "function" &&
            privateArea.hasClip(new Location(x, y, height))
        ) {
            return privateArea.getClip(new Location(x, y, height));
        }


        const r = RegionManager.getRegion(x, y);
        if (r) {
            return r.getClip(x, y, height);
        }
        return 0;
    }

    /** Per region, this tick's overlay that undoes the world's shared runtime changes (see getMapClipping). */
    private static readonly mapOverlays = new Map<number, { cycle: number; clips: Map<number, number> }>();

    /**
     * A tile's clipping from the cache map alone: what a client knows of a tile outside its scene, where it was
     * never sent the world's changes (an opened door, a felled tree, a spawned fire). Inside a client's scene the
     * live clipping is the same as the client's map, since every shared change there is sent to it
     * (ObjectManager.onRegionChange). Private-area and player-owned objects are never in the shared clipping.
     */
    public static getMapClipping(x: number, y: number, height: number): number {
        const regionId = RegionManager.regionIdForTile(x, y);
        const cycle = World.getProcessCycle();
        let overlay = RegionManager.mapOverlays.get(regionId);
        if (!overlay || overlay.cycle !== cycle) {
            overlay = { cycle, clips: RegionManager.buildMapOverlay(regionId) };
            RegionManager.mapOverlays.set(regionId, overlay);
        }
        return overlay.clips.get(RegionManager.mapTileKey(x, y, height)) ?? RegionManager.getClipping(x, y, height, null);
    }

    /** A tile's key on a map overlay: world coordinates, since an object near an edge clips tiles of the next region too. */
    private static mapTileKey(x: number, y: number, height: number): number {
        return ((height & 3) * 16384 + (x & 16383)) * 16384 + (y & 16383);
    }

    /**
     * The shared runtime objects taken out, and the map objects they removed put back, on an overlay for one region's tiles. An
     * object never spans more than one region edge, so the objects of the region and its eight neighbours are every one that can
     * clip its tiles; the overlay is keyed by world tile, so one spilling over an edge lands on the tile it covers.
     */
    private static buildMapOverlay(regionId: number): Map<number, number> {
        const clips = new Map<number, number>();
        const keyOf = (location: Location) => RegionManager.mapTileKey(location.getX(), location.getY(), location.getZ());
        // The overlay is a private area's clip layer, so the server's own clipping rules write to it.
        const layer = {
            hasClip: (location: Location) => clips.has(keyOf(location)),
            getClip: (location: Location) => clips.get(keyOf(location)) ?? 0,
            setClip: (location: Location, value: number) => { clips.set(keyOf(location), value); },
        } as unknown as PrivateArea;
        const onLayer = (object: GameObject): GameObject => {
            const copy = Object.create(object) as GameObject;
            copy.getPrivateArea = () => layer;
            return copy;
        };
        const regionX = regionId >> 8;
        const regionY = regionId & 0xff;
        const inRegion = (object: GameObject, rx: number, ry: number) =>
            object.getLocation().getX() >> 6 === rx && object.getLocation().getY() >> 6 === ry;
        const near = (object: GameObject) => Math.abs((object.getLocation().getX() >> 6) - regionX) <= 1
            && Math.abs((object.getLocation().getY() >> 6) - regionY) <= 1;
        const shared = (object: GameObject) => object != null && !object.getPrivateArea() && !object.getOwner() && near(object);
        // A stand-in for a map object (a door closed again) is the map's own state.
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (const object of ObjectManager.objectsInRegion(regionX + dx, regionY + dy)) {
                    if (shared(object) && inRegion(object, regionX + dx, regionY + dy) && !object.isBaseMap()) {
                        RegionManager.removeObjectClipping(onLayer(object));
                    }
                }
            }
        }
        for (const removed of World.getRemovedObjects()) {
            if (shared(removed)) RegionManager.addObjectClipping(onLayer(removed));
        }
        return clips;
    }

    /**
     * The objects the cache map itself puts on a tile, as a client that loaded the map has them: the shared map objects standing
     * there now and those the world removed since (the same set getMapClipping counts as the map's).
     */
    public static mapObjectsAt(x: number, y: number, z: number): GameObject[] {
        const here = (object: GameObject) => object != null && !object.getPrivateArea() && !object.getOwner()
            && object.getLocation().getX() === x && object.getLocation().getY() === y && object.getLocation().getZ() === z;
        const standing = (MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []).filter((object) => here(object) && object.isBaseMap());
        return [...standing, ...World.getRemovedObjects().onTile(x, y, z).filter(here)];
    }

    /**
     * The clipping one player walks on where their client differs from the shared world: map objects hidden from them alone
     * (ObjectManager.hideMapObjectFor) taken out, and objects shown to them alone (an owner's) put in, each in place of what
     * stands in its layer of the tile (a passage opened for one player), over `base` (their private area, or the shared clipping). The server paths a player's walk on what their client was sent, as the client
     * draws and blocks it. Null when there are none, so most players read `base` itself. A tile's flags are worked out when
     * read, from the objects near it, so a shared change on the same tile (a door opened) is never stale.
     */
    public static playerObjectLayer(player: Mobile, base: any): any | null {
        if (!player.isPlayer()) return null;
        const hidden = ObjectManager.hiddenMapObjectsFor(player.getAsPlayer());
        const owned = ObjectManager.ownedObjectsShownTo(player.getAsPlayer());
        if (hidden.length === 0 && owned.length === 0) return null;
        // A client holds one loc per layer of a tile: walls, wall decorations, scenery, floor decorations.
        const locLayer = (object: GameObject) => object.getType() <= 3 ? 0 : object.getType() <= 8 ? 1 : object.getType() <= 21 ? 2 : 3;
        const replaced = owned.flatMap((object) => MapObjects.getObjectsAt(object.getLocation(), object.getPrivateArea())
            .filter((standing) => !standing.getOwner() && locLayer(standing) === locLayer(object)));
        const changes = [...[...hidden, ...replaced].map((object) => ({ object, add: false })), ...owned.map((object) => ({ object, add: true }))];
        const baseClip = (location: Location) => base?.hasClip?.(location)
            ? base.getClip(location) : RegionManager.getClipping(location.getX(), location.getY(), location.getZ(), null);
        // Walls clip the next tile too, so an object reaches one tile past its footprint.
        const near = (object: GameObject, location: Location) => {
            const at = object.getLocation();
            const definition = object.getDefinition();
            const turned = (object.getFace() & 1) === 1;
            const width = Math.max(1, (turned ? definition?.getSizeY() : definition?.getSizeX()) ?? 1);
            const length = Math.max(1, (turned ? definition?.getSizeX() : definition?.getSizeY()) ?? 1);
            const dx = location.getX() - at.getX();
            const dy = location.getY() - at.getY();
            return location.getZ() === at.getZ() && dx >= -1 && dx <= width && dy >= -1 && dy <= length;
        };
        const keyOf = (location: Location) => RegionManager.mapTileKey(location.getX(), location.getY(), location.getZ());
        const clipAt = (location: Location): number => {
            const clips = new Map<number, number>();
            const layer = {
                hasClip: () => true,
                getClip: (tile: Location) => clips.get(keyOf(tile)) ?? baseClip(tile),
                setClip: (tile: Location, value: number) => { clips.set(keyOf(tile), value); },
            } as unknown as PrivateArea;
            for (const { object, add } of changes) {
                if (!near(object, location)) continue;
                const copy = Object.create(object) as GameObject;
                copy.getPrivateArea = () => layer;
                if (add) RegionManager.addObjectClipping(copy); else RegionManager.removeObjectClipping(copy);
            }
            return clips.get(keyOf(location)) ?? baseClip(location);
        };
        return {
            hasClip: (location: Location) => changes.some(({ object }) => near(object, location)) || (base?.hasClip?.(location) ?? false),
            getClip: (location: Location) => changes.some(({ object }) => near(object, location)) ? clipAt(location) : base?.getClip?.(location) ?? 0,
        };
    }

    public static wallExists(location: Location, area: PrivateArea, type: number) {
        const object = MapObjects.get(type, location, area);
        if (object) {
            const objectDef = object.getDefinition();
            if (!objectDef.name || objectDef.name === "null") {
                return true;
            }
        }
        return false;
    }

    public static wallsExist(location: Location, area: PrivateArea) {
        if (RegionManager.wallExists(location, area, 0)) {
            return true;
        }
        if (RegionManager.wallExists(location, area, 1)) {
            return true;
        }
        if (RegionManager.wallExists(location, area, 2)) {
            return true;
        }
        if (RegionManager.wallExists(location, area, 3)) {
            return true;
        }
        if (RegionManager.wallExists(location, area, 9)) {
            return true;
        }
        return false;
    }



    public static canMoveIsBlocked(pos: Location, direction: number, privateArea: PrivateArea) {
        if (direction === 0) {
            return !RegionManager.blockedNorthWest(pos, privateArea) && !RegionManager.blockedNorth(pos, privateArea) && !RegionManager.blockedWest(pos, privateArea);
        } else if (direction === 1) {
            return !RegionManager.blockedNorth(pos, privateArea);
        } else if (direction === 2) {
            return !RegionManager.blockedNorthEast(pos, privateArea) && !RegionManager.blockedNorth(pos, privateArea) && !RegionManager.blockedEast(pos, privateArea);
        } else if (direction === 3) {
            return !RegionManager.blockedWest(pos, privateArea);
        } else if (direction === 4) {
            return !RegionManager.blockedEast(pos, privateArea);
        } else if (direction === 5) {
            return !RegionManager.blockedSouthWest(pos, privateArea) && !RegionManager.blockedSouth(pos, privateArea) && !RegionManager.blockedWest(pos, privateArea);
        } else if (direction === 6) {
            return !RegionManager.blockedSouth(pos, privateArea);
        } else if (direction === 7) {
            return !RegionManager.blockedSouthEast(pos, privateArea) && !RegionManager.blockedSouth(pos, privateArea) && !RegionManager.blockedEast(pos, privateArea);
        }
        return false;
    }

    public static blockedProjectile(position: Location, privateArea: PrivateArea) {
        return (RegionManager.getClipping(position.getX(), position.getY(), position.getZ(), privateArea) & 0x20000) === 0;
    }

    // Floor decorations (0x40000) block steps just like locs and terrain, as in the route finder.
    public static blocked(pos: Location, privateArea: PrivateArea) {
        return (RegionManager.getClipping(pos.getX(), pos.getY(), pos.getZ(), privateArea) & RegionManager.BLOCKED_MASK) !== 0;
    }

    public static blockedNorth(pos: Location, privateArea: PrivateArea) {
        return (RegionManager.getClipping(pos.getX(), pos.getY() + 1, pos.getZ(), privateArea) & 0x12c0120) !== 0;
    }

    public static blockedEast(pos: Location, privateArea: PrivateArea) {
        return (RegionManager.getClipping(pos.getX() + 1, pos.getY(), pos.getZ(), privateArea) & 0x12c0180) !== 0;
    }

    public static blockedSouth(pos: Location, privateArea: PrivateArea) {
        return (RegionManager.getClipping(pos.getX(), pos.getY() - 1, pos.getZ(), privateArea) & 0x12c0102) !== 0;
    }

    public static blockedWest(pos: Location, privateArea: PrivateArea): boolean {
        return (RegionManager.getClipping(pos.getX() - 1, pos.getY(), pos.getZ(), privateArea) & 0x12c0108) != 0;
    }

    public static blockedNorthEast(pos: Location, privateArea: PrivateArea): boolean {
        return (RegionManager.getClipping(pos.getX() + 1, pos.getY() + 1, pos.getZ(), privateArea) & 0x12c01e0) != 0;
    }

    public static blockedNorthWest(pos: Location, privateArea: PrivateArea): boolean {
        return (RegionManager.getClipping(pos.getX() - 1, pos.getY() + 1, pos.getZ(), privateArea) & 0x12c0138) != 0;
    }

    public static blockedSouthEast(pos: Location, privateArea: PrivateArea): boolean {
        return (RegionManager.getClipping(pos.getX() + 1, pos.getY() - 1, pos.getZ(), privateArea) & 0x12c0183) != 0;
    }

    public static blockedSouthWest(pos: Location, privateArea: PrivateArea): boolean {
        return (RegionManager.getClipping(pos.getX() - 1, pos.getY() - 1, pos.getZ(), privateArea) & 0x12c010e) != 0;
    }
    public static canProjectileAttack(attacker: Mobile, from: Location, to: Location, target: Mobile | null = null): boolean {
        return RegionManager.withProjectileActors([attacker, target],
            () => RegionManager.canProjectileAttackBetween(attacker, from, to));
    }

    private static canProjectileAttackBetween(attacker: Mobile, from: Location, to: Location): boolean {
        let a = from;
        let b = to;
        if (a.getX() > b.getX()) {
            a = to;
            b = from;
        }
        return RegionManager.canProjectileMove(
            a.getX(),
            a.getY(),
            b.getX(),
            b.getY(),
            a.getZ(),
            attacker.getSize(),
            attacker.getSize(),
            attacker.getPrivateArea()
        );
    }
    public static canProjectileAttackTarget(attacker: Mobile, target: Mobile): boolean {
        let a = attacker.getLocation();
        let b = target.getLocation();

        if (attacker.isPlayer() && target.isPlayer()) {
            if (a.getX() > b.getX()) {
                a = target.getLocation();
                b = attacker.getLocation();
            }
        } else if (target.isPlayer()) {
            a = target.getLocation();
            b = attacker.getLocation();
        }
        return RegionManager.canProjectileAttack(attacker, a, b, target);
    }

    public static canProjectileAttackReturn(a: Location, b: Location, size: number, area: PrivateArea): boolean {
        return RegionManager.canProjectileMove(a.getX(), a.getY(), b.getX(), b.getY(), a.getZ(), size, size, area);
    }

    public static canProjectileAttackBounds(
        source: Location,
        destination: Location,
        sourceWidth: number,
        sourceLength: number,
        destinationWidth: number,
        destinationLength: number,
        area: PrivateArea
    ): boolean {
        const coordinate = (origin: number, other: number, size: number) =>
            origin >= other ? origin : origin + size - 1 <= other ? origin + size - 1 : other;
        const startX = coordinate(source.getX(), destination.getX(), Math.max(1, sourceWidth));
        const startY = coordinate(source.getY(), destination.getY(), Math.max(1, sourceLength));
        const endX = coordinate(destination.getX(), source.getX(), Math.max(1, destinationWidth));
        const endY = coordinate(destination.getY(), source.getY(), Math.max(1, destinationLength));
        return RegionManager.canProjectileRay(startX, startY, endX, endY, source.getZ(), area);
    }

    public static canProjectileMove(startX: number, startY: number, endX: number, endY: number, height: number, xLength: number, yLength: number, privateArea: PrivateArea) {
        const coordinate = (origin: number, other: number, size: number) =>
            origin >= other ? origin : origin + size - 1 <= other ? origin + size - 1 : other;
        return RegionManager.canProjectileRay(
            coordinate(startX, endX, Math.max(1, xLength)),
            coordinate(startY, endY, Math.max(1, yLength)),
            endX,
            endY,
            height,
            privateArea
        );
    }

    /** The shooter and target of the sight lines being read (RegionManager.withProjectileActors). */
    private static projectileActors: ReadonlyArray<Mobile | null | undefined> = [];

    /**
     * Reads sight lines for a shot between these actors: an NPC that stops shots does not stop one
     * it fires or one aimed at it. Any other blocker on the line still does, also one sharing a
     * tile with the target.
     */
    public static withProjectileActors<T>(actors: ReadonlyArray<Mobile | null | undefined>, read: () => T): T {
        const previous = RegionManager.projectileActors;
        RegionManager.projectileActors = actors;
        try {
            return read();
        } finally {
            RegionManager.projectileActors = previous;
        }
    }

    private static getProjectileClipping(x: number, y: number, height: number, privateArea: PrivateArea): number {
        // Dynamic NPC blockers must not enter the map clips used by movement pathfinding.
        return RegionManager.getClipping(x, y, height, privateArea) |
            (World.isProjectileBlockingNpcOnTile(x, y, height, privateArea, RegionManager.projectileActors)
                ? RegionManager.PROJECTILE_TILE_BLOCKED : 0);
    }

    private static canProjectileRay(
        startX: number,
        startY: number,
        endX: number,
        endY: number,
        height: number,
        privateArea: PrivateArea
    ): boolean {
        if (startX === endX && startY === endY) return true;
        const deltaX = endX - startX;
        const deltaY = endY - startY;
        const east = deltaX >= 0;
        const north = deltaY >= 0;
        let xFlags = RegionManager.UNLOADED_TILE | RegionManager.UNKNOWN |
            RegionManager.PROJECTILE_TILE_BLOCKED |
            (east ? RegionManager.PROJECTILE_WEST_BLOCKED : RegionManager.PROJECTILE_EAST_BLOCKED);
        let yFlags = RegionManager.UNLOADED_TILE | RegionManager.UNKNOWN |
            RegionManager.PROJECTILE_TILE_BLOCKED |
            (north ? RegionManager.PROJECTILE_SOUTH_BLOCKED : RegionManager.PROJECTILE_NORTH_BLOCKED);
        const scale = 65536;
        const halfTile = scale / 2;

        if (Math.abs(deltaX) > Math.abs(deltaY)) {
            const offsetX = east ? 1 : -1;
            let scaledY = startY * scale + halfTile + (north ? 0 : -1);
            const tangent = Math.trunc(deltaY * scale / Math.abs(deltaX));
            for (let x = startX; x !== endX;) {
                x += offsetX;
                const y = Math.floor(scaledY / scale);
                const atEnd = x === endX && y === endY;
                if ((RegionManager.getProjectileClipping(x, y, height, privateArea) &
                    (atEnd ? xFlags & ~RegionManager.PROJECTILE_TILE_BLOCKED : xFlags)) !== 0) return false;
                scaledY += tangent;
                const nextY = Math.floor(scaledY / scale);
                const nextAtEnd = x === endX && nextY === endY;
                if (nextY !== y && (RegionManager.getProjectileClipping(x, nextY, height, privateArea) &
                    (nextAtEnd ? yFlags & ~RegionManager.PROJECTILE_TILE_BLOCKED : yFlags)) !== 0) return false;
            }
        } else {
            const offsetY = north ? 1 : -1;
            let scaledX = startX * scale + halfTile + (east ? 0 : -1);
            const tangent = Math.trunc(deltaX * scale / Math.abs(deltaY));
            for (let y = startY; y !== endY;) {
                y += offsetY;
                const x = Math.floor(scaledX / scale);
                const atEnd = x === endX && y === endY;
                if ((RegionManager.getProjectileClipping(x, y, height, privateArea) &
                    (atEnd ? yFlags & ~RegionManager.PROJECTILE_TILE_BLOCKED : yFlags)) !== 0) return false;
                scaledX += tangent;
                const nextX = Math.floor(scaledX / scale);
                const nextAtEnd = nextX === endX && y === endY;
                if (nextX !== x && (RegionManager.getProjectileClipping(nextX, y, height, privateArea) &
                    (nextAtEnd ? xFlags & ~RegionManager.PROJECTILE_TILE_BLOCKED : xFlags)) !== 0) return false;
            }
        }
        return true;
    }
    public static canMove(startX: number, startY: number, endX: number, endY: number, height: number, xLength: number, yLength: number, privateArea: PrivateArea): boolean {
        let diffX = endX - startX;
        let diffY = endY - startY;
        let max = Math.max(Math.abs(diffX), Math.abs(diffY));
        for (let ii = 0; ii < max; ii++) {
            let currentX = endX - diffX;
            let currentY = endY - diffY;
            if ((xLength > 1 || yLength > 1) && diffX !== 0 && diffY !== 0) {
                if (!RegionManager.canStepDiagonally(currentX, currentY, Math.sign(diffX), Math.sign(diffY), height, xLength, yLength, privateArea)) {
                    return false;
                }
            } else for (let i = 0; i < xLength; i++) {
                for (let i2 = 0; i2 < yLength; i2++)
                    if (diffX < 0 && diffY < 0) {
                        if ((RegionManager.getClipping((currentX + i) - 1, (currentY + i2) - 1, height, privateArea) & 0x12c010e) !== 0
                            || (RegionManager.getClipping((currentX + i) - 1, currentY + i2, height, privateArea) & 0x12c0108) !== 0
                            || (RegionManager.getClipping(currentX + i, (currentY + i2) - 1, height, privateArea) & 0x12c0102) !== 0)
                            return false;
                    } else if (diffX > 0 && diffY > 0) {
                        if ((RegionManager.getClipping(currentX + i + 1, currentY + i2 + 1, height, privateArea) & 0x12c01e0) !== 0
                            || (RegionManager.getClipping(currentX + i + 1, currentY + i2, height, privateArea) & 0x12c0180) !== 0
                            || (RegionManager.getClipping(currentX + i, currentY + i2 + 1, height, privateArea) & 0x12c0120) !== 0)
                            return false;
                    } else if (diffX < 0 && diffY > 0) {
                        if ((RegionManager.getClipping((currentX + i) - 1, currentY + i2 + 1, height, privateArea) & 0x12c0138) !== 0
                            || (RegionManager.getClipping((currentX + i) - 1, currentY + i2, height, privateArea) & 0x12c0108) !== 0
                            || (RegionManager.getClipping(currentX + i, currentY + i2 + 1, height, privateArea) & 0x12c0120) !== 0)
                            return false;
                    } else if (diffX > 0 && diffY < 0) {
                        if ((RegionManager.getClipping(currentX + i + 1, (currentY + i2) - 1, height, privateArea) & 0x12c0183) !== 0
                            || (RegionManager.getClipping(currentX + i + 1, currentY + i2, height, privateArea) & 0x12c0180) !== 0
                            || (RegionManager.getClipping(currentX + i, (currentY + i2) - 1, height, privateArea) & 0x12c0102) !== 0)
                            return false;
                    } else if (diffX > 0 && diffY === 0) {
                        if ((RegionManager.getClipping(currentX + i + 1, currentY + i2, height, privateArea) & 0x12c0180) !== 0)
                            return false;
                    } else if (diffX < 0 && diffY === 0) {
                        if ((RegionManager.getClipping((currentX + i) - 1, currentY + i2, height, privateArea) & 0x12c0108) !== 0)
                            return false;
                    } else if (diffX === 0 && diffY > 0) {
                        if ((RegionManager.getClipping(currentX + i, currentY + i2 + 1, height, privateArea) & 0x12c0120) !== 0)
                            return false;
                    } else if (diffX === 0 && diffY < 0
                        && (RegionManager.getClipping(currentX + i, (currentY + i2) - 1, height, privateArea) & 0x12c0102) !== 0)
                        return false;

            }

            if (diffX < 0) {
                diffX++;
            }
            else if (diffX > 0) {
                diffX--;
            }
            if (diffY < 0) {
                diffY++;
            }
            else if (diffY > 0)
                diffY--;
        }

        return true;
    }

    /**
     * One diagonal step of an actor larger than 1x1 from its south-west tile (x, y): only the tiles it steps into
     * are checked (the new corner, the new column and the new row), as OSRS's route finder does (rsmod,
     * RsmodRouteFinding's size-N diagonals). Checking beside every tile of the old footprint as well refused
     * 3,187 of 14,156 diagonal steps size-2+ NPCs made in 400 rsprox.net recordings, and left large NPCs stuck
     * where the route finder had them cut a corner.
     */
    private static canStepDiagonally(x: number, y: number, dx: number, dy: number, height: number,
        xLength: number, yLength: number, privateArea: PrivateArea): boolean {
        const blocked = (tileX: number, tileY: number, mask: number) =>
            (RegionManager.getClipping(tileX, tileY, height, privateArea) & mask) !== 0;
        // The step's own wall bits on the shared base (objects, blocked floor): corner, column and row masks.
        const corner = dx < 0 ? (dy > 0 ? 0x12c0138 : 0x12c010e) : (dy > 0 ? 0x12c01e0 : 0x12c0183);
        const column = dx < 0 ? 0x12c013e : 0x12c01e3;
        const row = dy > 0 ? 0x12c01f8 : 0x12c018f;
        const columnX = dx < 0 ? x - 1 : x + xLength;
        const rowY = dy > 0 ? y + yLength : y - 1;
        if (blocked(columnX, rowY, corner)) return false;
        for (let i = 1; i < yLength; i++) {
            if (blocked(columnX, dy > 0 ? y + i : y + i - 1, column)) return false;
        }
        for (let i = 1; i < xLength; i++) {
            if (blocked(dx < 0 ? x + i - 1 : x + i, rowY, row)) return false;
        }
        return true;
    }

    public static canMovestart(start: Location, end: Location, xLength: number, yLength: number, privateArea: PrivateArea): boolean {
        return this.canMove(start.getX(), start.getY(), end.getX(), end.getY(), start.getZ(), xLength, yLength, privateArea);
    }

    public static canMoveposition(position: Location, direction: Direction, size: number, privateArea: PrivateArea): boolean {
        const end = position.transform(direction.getX(), direction.getY());
        return this.canMove(position.getX(), position.getY(), end.getX(), end.getY(), position.getZ(), size, size, privateArea);
    }

    private static clearRegionMapObjects(regionId: number): void {
        MapObjects.mapObjects.deleteRegion(regionId);
    }

    /**
     * Lays the world's runtime state over a region the cache has just loaded (again): map
     * objects removed at runtime come out and runtime objects go back in, clipping included,
     * so collision matches what ObjectManager.onRegionChange shows clients. Private-area and
     * player-owned objects keep their own clipping and are not part of the region's.
     */
    private static replayWorldObjects(regionId: number): void {
        const regionX = regionId >> 8;
        const regionY = regionId & 0xff;
        const shared = (object: GameObject) => object != null && !object.getPrivateArea() && !object.getOwner()
            && object.getLocation().getX() >> 6 === regionX && object.getLocation().getY() >> 6 === regionY;
        const loadRemovals: GameObject[] = [];
        RegionManager.loadRemovals.set(regionId, loadRemovals);
        for (const removed of World.getRemovedObjects()) {
            if (!shared(removed)) continue;
            const location = removed.getLocation();
            const standing = MapObjects.mapObjects.get(MapObjects.getHash(location.getX(), location.getY(), location.getZ()));
            // Only one the load put back: a replaced map may no longer have it.
            if (standing?.some((object) => object.getId() === removed.getId()
                && object.getType() === removed.getType() && object.getFace() === removed.getFace())) {
                MapObjects.remove(removed);
                loadRemovals.push(removed);
            }
        }
        for (const object of ObjectManager.objectsInRegion(regionX, regionY)) {
            if (shared(object)) MapObjects.add(object);
        }
    }

    /**
     * Whether the latest load of the object's region placed this map object, which a runtime
     * removal then took out again. Region-loaded hooks run after that replay, so this tells a
     * load that still has the object apart from one whose map data no longer does.
     */
    public static wasRemovedOnLoad(id: number, type: number, face: number, x: number, y: number, z: number): boolean {
        const removals = RegionManager.loadRemovals.get(RegionManager.regionIdForTile(x, y)) ?? [];
        return removals.some((object) => object.getId() === id && object.getType() === type && object.getFace() === face
            && object.getLocation().getX() === x && object.getLocation().getY() === y && object.getLocation().getZ() === z);
    }

    public static reloadRegion(regionId: number): boolean {
        const region = RegionManager.getRegionid(regionId);
        if (!region) {
            return false;
        }
        RegionManager.loadingRegions.delete(regionId);
        const laidOutside = RegionManager.clipsOutside(regionId, [regionId]);
        RegionManager.clearRegionMapObjects(regionId);
        region.clips = undefined;
        region.roofTiles = undefined;
        region.waterTiles = undefined;
        region.floorTiles = undefined;
        region.setLoaded(false);

        const absX = ((regionId >> 8) & 0xff) * 64;
        const absY = (regionId & 0xff) * 64;
        RegionManager.loadMapFiles(absX, absY);
        if (region.isLoaded()) {
            RegionManager.replayNeighbourClipping(regionId, absX, absY);
            RegionManager.clearGoneClipping(regionId, laidOutside);
        }
        NativeClientMap.refresh(regionId);
        return region.isLoaded();
    }

    /**
     * What the standing map objects of `fromRegions` put on the tiles outside `regionId`, near its border (each world tile's
     * flags, by mapTileKey).
     */
    private static clipsOutside(regionId: number, fromRegions: number[]): Map<number, number> {
        const clips = new Map<number, number>();
        const keyOf = (at: Location) => RegionManager.mapTileKey(at.getX(), at.getY(), at.getZ());
        // As in buildMapOverlay: a private area's clip layer, so the server's own clipping rules write to it.
        const layer = {
            hasClip: () => true,
            getClip: (at: Location) => clips.get(keyOf(at)) ?? 0,
            setClip: (at: Location, value: number) => {
                if (RegionManager.regionIdForTile(at.getX(), at.getY()) !== regionId) clips.set(keyOf(at), value);
            },
        } as unknown as PrivateArea;
        // An object lies up to 16 tiles out, and one that covers the same tile starts up to 16 further.
        const reach = 32;
        const west = (regionId >> 8) * 64 - reach;
        const south = (regionId & 0xff) * 64 - reach;
        const across = 64 + 2 * reach;
        for (const from of fromRegions) {
            MapObjects.mapObjects.visitRegion(from, (id, x, y, z, type, face) => {
                if (x < west || x >= west + across || y < south || y >= south + across) return;
                RegionManager.addClippingFor(id, x, y, z, type, face, layer);
            });
        }
        return clips;
    }

    /**
     * An object of the reloaded region that is gone also leaves the neighbours' tiles it reached: of the flags the region
     * had put there (`laid`), those that nothing standing there now accounts for.
     */
    private static clearGoneClipping(regionId: number, laid: Map<number, number>): void {
        const unaccounted = (standing: Map<number, number>) => {
            for (const [tile, flags] of laid) {
                const gone = flags & ~(standing.get(tile) ?? 0);
                if (gone) laid.set(tile, gone);
                else laid.delete(tile);
            }
        };
        unaccounted(RegionManager.clipsOutside(regionId, [regionId]));
        if (laid.size === 0) return;
        const regionX = regionId >> 8;
        const regionY = regionId & 0xff;
        const neighbours: number[] = [];
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const id = ((regionX + dx) << 8) | (regionY + dy);
                if (id !== regionId && regionX + dx >= 0 && regionY + dy >= 0 && RegionManager.regions.get(id)?.isLoaded()) neighbours.push(id);
            }
        }
        unaccounted(RegionManager.clipsOutside(regionId, neighbours));
        for (const [tile, gone] of laid) {
            RegionManager.removeClipping(Math.floor(tile / 16384) % 16384, tile % 16384, Math.floor(tile / (16384 * 16384)), gone, null);
        }
    }

    /**
     * Clearing a region's clipping also clears what its neighbours' objects put on its border tiles (a wall of the next
     * region's last row flags this one's first, a large object reaches over), and only the neighbours' own load put it
     * there. So their standing objects, up to the largest an object reaches, lay it on again, on this region's tiles only.
     */
    private static replayNeighbourClipping(regionId: number, absX: number, absY: number): void {
        const regionX = regionId >> 8;
        const regionY = regionId & 0xff;
        const reach = 16;
        RegionManager.clipOnlyRegion = regionId;
        try {
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    if ((dx === 0 && dy === 0) || regionX + dx < 0 || regionY + dy < 0) continue;
                    const neighbourId = ((regionX + dx) << 8) | (regionY + dy);
                    if (!RegionManager.regions.get(neighbourId)?.isLoaded()) continue;
                    MapObjects.mapObjects.visitRegion(neighbourId, (id, x, y, z, type, face) => {
                        if (x < absX - reach || x >= absX + 64 + reach || y < absY - reach || y >= absY + 64 + reach) return;
                        RegionManager.addClippingFor(id, x, y, z, type, face, null);
                    });
                }
            }
        } finally {
            RegionManager.clipOnlyRegion = -1;
        }
    }

    public static loadMapFiles(x: number, y: number, loadSurroundings = true) {
        try {
            const regionId = RegionManager.regionIdForTile(x, y);
            const r: Region = RegionManager.getRegionid(regionId);

            if (r == null || r == undefined || !r) {
                return;
            }
            if (RegionManager.loadingRegions.has(regionId) || r.isLoaded()) {
                return;
            }
            RegionManager.loadingRegions.add(regionId);


            // Attempt to create streams..
            const replacement = MapRegionReplacementManager.getReplacementMapData(regionId);
            const cached = CacheMaps.getRegion(regionId);
            const gFileData = replacement?.terrainData
                ? replacement.terrainData
                : cached?.terrainData;
            const oFileData = replacement
                ? (replacement.objectData ?? cached?.objectData)
                : cached?.objectData;

            // Don't allow ground file to be invalid..
            if (!gFileData) {
                RegionManager.loadingRegions.delete(regionId);
                return;
            }

            ++RegionManager.mapLoadRevision;
            // Read values using our streams..
            const groundStream = new Buffer(gFileData);
            const absX = (r.getRegionId() >> 8) * 64;
            const absY = (r.getRegionId() & 0xff) * 64;
            const heightMap = Array.from({ length: 4 }, () =>
                Array.from({ length: 64 }, () => new Array(64).fill(0))
            );
            const roofTiles = new Uint8Array(2048);
            const waterTiles = new Uint8Array(512);
            // Which tiles of each plane as stored have an overlay or underlay (a floor), before bridges shift them (below).
            const storedFloor = new Uint8Array(2048);
            const newTerrainFormat = CachePipeline.getActive().revision >= 209;
            for (let z = 0; z < 4; z++) {
                for (let tileX = 0; tileX < 64; tileX++) {
                    for (let tileY = 0; tileY < 64; tileY++) {
                        let overlayId = 0;
                        let underlayId = 0;
                        while (true) {
                            const tileType = newTerrainFormat
                                ? groundStream.readUShort()
                                : groundStream.readUnsignedByte();
                            if (tileType === 0) {
                                break;
                            } else if (tileType === 1) {
                                groundStream.readUnsignedByte();
                                break;
                            } else if (tileType <= 49) {
                                overlayId = newTerrainFormat
                                    ? groundStream.readUShort()
                                    : groundStream.readUnsignedByte();
                            } else if (tileType <= 81) {
                                heightMap[z][tileX][tileY] = tileType - 49;
                                if (((tileType - 49) & Region.TILE_FLAG_UNDER_ROOF) !== 0) {
                                    const index = (z << 12) | (tileX << 6) | tileY;
                                    roofTiles[index >> 3] |= 1 << (index & 7);
                                }
                            } else {
                                underlayId = tileType - 81;
                            }
                        }
                        if (overlayId !== 0 || underlayId !== 0) {
                            const index = (z << 12) | (tileX << 6) | tileY;
                            storedFloor[index >> 3] |= 1 << (index & 7);
                        }
                        if (z === 0 && isWaterOverlayId(overlayId)) {
                            const index = (tileX << 6) | tileY;
                            waterTiles[index >> 3] |= 1 << (index & 7);
                        }
                    }
                }
            }
            r.waterTiles = waterTiles;
            // As displayed: under a bridge flag (plane 1's setting 2) every plane shows the one above it, as clipping does below.
            const floorTiles = new Uint8Array(2048);
            const stored = (plane: number, x: number, y: number) => {
                const index = (plane << 12) | (x << 6) | y;
                return plane <= 3 && (storedFloor[index >> 3] & (1 << (index & 7))) !== 0;
            };
            for (let z = 1; z < 4; z++) {
                for (let tileX = 0; tileX < 64; tileX++) {
                    for (let tileY = 0; tileY < 64; tileY++) {
                        const bridge = (heightMap[1][tileX][tileY] & 2) === 2;
                        if (stored(bridge ? z + 1 : z, tileX, tileY)) {
                            const index = (z << 12) | (tileX << 6) | tileY;
                            floorTiles[index >> 3] |= 1 << (index & 7);
                        }
                    }
                }
            }
            r.floorTiles = floorTiles;
            for (let i = 0; i < 4; i++) {
                for (let i2 = 0; i2 < 64; i2++) {
                    for (let i3 = 0; i3 < 64; i3++) {
                        if ((heightMap[i][i2][i3] & 1) === 1) {
                            let height = i;
                            if ((heightMap[1][i2][i3] & 2) === 2) {
                                height--;
                            }
                            if (height >= 0 && height <= 3) {
                                RegionManager.addClipping(absX + i2, absY + i3, height, 0x200000, null, r);
                            }
                        }
                    }
                }
            }

            if (oFileData != null) {
                const objectStream = new Buffer(oFileData);
                let objectId = -1;
                let incr;
                while ((incr = objectStream.readSmart()) !== 0) {
                    objectId += incr;
                    let location = 0;
                    let incr2;
                    while ((incr2 = objectStream.getUSmart()) !== 0) {
                        location += incr2 - 1;
                        const localX = (location >> 6 & 0x3f);
                        const localY = (location & 0x3f);
                        let height = location >> 12;
                        const hash = objectStream.readUnsignedByte();
                        const type = hash >> 2;
                        const direction = hash & 0x3;
                        if (localX < 0 || localX >= 64 || localY < 0 || localY >= 64) {
                            continue;
                        }
                        if ((heightMap[1][localX][localY] & 2) === 2) {
                            height--;
                        }

                        // Add object..
                        if (height >= 0 && height <= 3) {
                            RegionManager.addObject(objectId, absX + localX, absY + localY, height, type, direction);
                        }
                    }
                }
            }
            MapObjects.mapObjects.seal(regionId);
            r.roofTiles = roofTiles;
            r.setLoaded(true);
            RegionManager.replayWorldObjects(regionId);
            PluginManager.emitRegionLoaded({
                regionId,
                absX,
                absY,
            });
            RegionManager.loadingRegions.delete(regionId);
            if (loadSurroundings) {
                const mapX = regionId >> 8;
                const mapY = regionId & 0xff;
                for (let deltaX = -1; deltaX <= 1; deltaX++) {
                    for (let deltaY = -1; deltaY <= 1; deltaY++) {
                        if (deltaX !== 0 || deltaY !== 0) {
                            RegionManager.loadMapFiles(
                                (mapX + deltaX) * 64,
                                (mapY + deltaY) * 64,
                                false
                            );
                        }
                    }
                }
            }
        } catch (e) {
            console.error(e);
            RegionManager.loadingRegions.delete(RegionManager.regionIdForTile(x, y));
        }
    }
}
