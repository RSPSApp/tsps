import type { OsrsClient } from "../../OsrsClient";
import type { IProjectileManager } from "../../interfaces/IProjectileManager";
import type { GfxManager } from "../../../render/gfx/GfxManager";
import { RS_TO_RADIANS } from "../../../rs/MathConstants";
import type { HdOptions } from "./HdConfig";
import type { HdObjectLightDefinition } from "./hdObjectLightData";
import data from "./hdEntityLightData.json";

interface EntityLight extends HdObjectLightDefinition {
    offset?: readonly [number, number, number];
    spawnDelay?: number;
    fadeOutDuration?: number;
    despawnDelay?: number;
    fixedDespawnTime?: boolean;
    visibleFromOtherPlanes?: boolean;
    waitForAnimation?: boolean;
    animationIds?: readonly number[];
    excludeAnimationIds?: readonly number[];
}

export type HdLightOptions = Readonly<Pick<HdOptions,
    "objectLights" | "npcLights" | "petLights" | "thrallLights" | "spotanimLights" | "projectileLights"> &
    Partial<Pick<HdOptions, "objectLightStrength" | "objectLightRange">>>;

const registry = data as unknown as {
    lights: readonly EntityLight[];
    npc: Readonly<Record<number, readonly number[] | undefined>>;
    spotanim: Readonly<Record<number, readonly number[] | undefined>>;
    projectile: Readonly<Record<number, readonly number[] | undefined>>;
    thralls: readonly number[];
};
const thrallIds = new Set(registry.thralls);

export interface HdEntityLightHost {
    playerPosUni: ArrayLike<number>;
    getPlayerRawPlane(): number;
    sampleHeightAtExactPlane(x: number, z: number, plane: number): number;
    osrsClient: Partial<Pick<OsrsClient,
        "npcEcs" | "npcTypeLoader" | "playerEcs" | "spotAnimTypeLoader" | "resolveNpcExamineTypeId">>;
    mapManager: { worldEntityMapIds?: ReadonlySet<number> };
    gfxManager?: GfxManager;
    getActorGfxManager?(): GfxManager | undefined;
    getProjectileManager?(): IProjectileManager | undefined;
}

export interface HdLightCandidate {
    x: number; y: number; z: number; light: HdObjectLightDefinition; seed: number; distance: number; fade?: number; object?: true;
}

interface LightOrigin {
    x: number; y: number; z: number; plane: number; orientation: number; size: number; animation: number; seed: number;
    start?: number; end?: number;
}

type LightSource = "npc" | "spotanim" | "projectile";
type DirectionOffset = (alignment: string, rotation: number, width: number, length: number) => [number, number];

function fadeAmount(light: EntityLight, begin: number, end: number, now: number): number {
    const start = begin + (light.spawnDelay ?? 0);
    const finish = light.fixedDespawnTime ? Math.min(end, start + (light.despawnDelay ?? 0)) : end;
    if (now < start || now >= finish) return 0;
    const fadeIn = light.fadeInDuration > 0 ? (now - start) / light.fadeInDuration : 1;
    const fadeOut = (light.fadeOutDuration ?? 50) > 0 ? (finish - now) / (light.fadeOutDuration ?? 50) : 1;
    return Math.min(1, fadeIn, fadeOut);
}

/** Active entities use the same nearest-lights budget as static scenery. */
export class HdEntityLights {
    private readonly activation = new Map<string, { startedAt: number; generation: number }>();
    private generation = 0;

    collect(host: HdEntityLightHost, options: HdLightOptions, candidates: HdLightCandidate[], now: number,
        offsetAt: DirectionOffset, range: number, plane = host.getPlayerRawPlane()): void {
        const client = host.osrsClient;
        const playerX = host.playerPosUni[0], playerZ = host.playerPosUni[1];
        const generation = ++this.generation;
        const near = (x: number, z: number) => Math.abs(x - playerX) <= range && Math.abs(z - playerZ) <= range;
        const append = (source: LightSource, id: number, origin: LightOrigin) => {
            if (!near(origin.x, origin.z)) return;
            for (const lightIndex of registry[source][id] ?? []) {
                const light = registry.lights[lightIndex];
                if (origin.plane !== plane && !light.visibleFromOtherPlanes) continue;
                if (light.animationIds && !light.animationIds.includes(origin.animation)) continue;
                if (light.excludeAnimationIds?.includes(origin.animation)) continue;
                if (light.waitForAnimation && origin.animation < 0) continue;
                // Include the definition index so an NPC-changing animation restarts its own light.
                const key = `${source}:${origin.seed}:${lightIndex}`;
                let state = this.activation.get(key);
                if (!state) {
                    state = { startedAt: origin.start ?? now, generation };
                    this.activation.set(key, state);
                }
                state.generation = generation;
                const fade = fadeAmount(light, state.startedAt, origin.end ?? Infinity, now);
                if (fade <= 0) continue;
                const orientation = origin.orientation * RS_TO_RADIANS;
                let x = origin.x, y = origin.y - light.height / 128, z = origin.z;
                if (light.offset) {
                    const [dx, dy, dz] = light.offset;
                    x += (-Math.cos(orientation) * dx - Math.sin(orientation) * dz) / 128;
                    y -= dy / 128;
                    z += (-Math.cos(orientation) * dz + Math.sin(orientation) * dx) / 128;
                } else if (light.alignment !== "CENTER") {
                    const [dx, dz] = offsetAt(light.alignment, origin.orientation / 512, origin.size, origin.size);
                    x += dx;
                    z += dz;
                }
                candidates.push({ x, y, z, light, seed: origin.seed ^ lightIndex,
                    distance: (x - playerX) ** 2 + (z - playerZ) ** 2, fade });
            }
        };

        const npcs = client.npcEcs;
        if (npcs && (options.npcLights || options.petLights || options.thrallLights)) {
            npcs.forEachActive(index => {
                if (!npcs.isLinked(index) || npcs.getWorldViewId(index) >= 0) return;
                const x = npcs.getWorldX(index) / 128, z = npcs.getWorldY(index) / 128;
                if (!near(x, z)) return;
                const seed = npcs.getServerId(index);
                const id = client.resolveNpcExamineTypeId?.(seed) ?? npcs.getNpcTypeId(index);
                if (!registry.npc[id]) return;
                const enabled = thrallIds.has(id) ? options.thrallLights
                    : client.npcTypeLoader?.load(id)?.isFollower ? options.petLights : options.npcLights;
                if (!enabled) return;
                const level = npcs.getLevel(index);
                append("npc", id, { x, z, y: host.sampleHeightAtExactPlane(x, z, level), plane: level,
                    orientation: npcs.getRotation(index), size: npcs.getSize(index), animation: npcs.getSeqId(index), seed });
            });
        }

        const gfx = options.spotanimLights ? host.getActorGfxManager?.() ?? host.gfxManager : undefined;
        for (const effect of gfx?.activeInstances() ?? []) {
            if (effect.startTimeMs === undefined || !registry.spotanim[effect.spotId]) continue;
            let x: number, z: number, level: number, orientation = 0;
            let height = effect.yOffsetTiles ?? 0;
            if (effect.world) {
                const world = effect.world;
                if (world.mapId !== undefined && host.mapManager.worldEntityMapIds?.has(world.mapId)) continue;
                x = world.tileX + 0.5;
                z = world.tileY + 0.5;
                level = world.level;
                height = world.heightOffsetTiles ?? 0;
            } else if (effect.attachNpcServerId !== undefined && npcs) {
                const index = npcs.getEcsIdForServer(effect.attachNpcServerId);
                if (index === undefined || npcs.getWorldViewId(index) >= 0) continue;
                x = npcs.getWorldX(index) / 128;
                z = npcs.getWorldY(index) / 128;
                level = npcs.getLevel(index);
                orientation = npcs.getRotation(index);
            } else if (effect.attachPlayerServerId !== undefined && client.playerEcs) {
                const players = client.playerEcs;
                const index = players.getIndexForServerId(effect.attachPlayerServerId);
                if (index === undefined || players.getWorldViewId(index) >= 0) continue;
                x = players.getX(index) / 128;
                z = players.getY(index) / 128;
                level = players.getLevel(index);
                orientation = players.getRotation(index);
            } else continue;
            if (!near(x, z)) continue;
            const animation = client.spotAnimTypeLoader?.load(effect.spotId)?.sequenceId ?? -1;
            append("spotanim", effect.spotId, { x, z, y: host.sampleHeightAtExactPlane(x, z, level) - height,
                plane: level, orientation, size: 1, animation, seed: effect.id, start: effect.startTimeMs, end: effect.endTimeMs });
        }

        const projectiles = options.projectileLights ? host.getProjectileManager?.()?.activeProjectiles?.() : undefined;
        if (projectiles) for (const [id, projectile] of projectiles) {
            if (!projectile.hasStarted() || !registry.projectile[projectile.projectileId]) continue;
            const position = projectile.getPosition();
            const animation = client.spotAnimTypeLoader?.load(projectile.projectileId)?.sequenceId ?? -1;
            append("projectile", projectile.projectileId, { x: position.x / 128, y: position.z / 128, z: position.y / 128,
                plane: projectile.plane, orientation: projectile.yaw, size: 1, animation, seed: id });
        }
        for (const [key, state] of this.activation) {
            if (state.generation !== generation) this.activation.delete(key);
        }
    }

    clear(): void {
        this.activation.clear();
    }
}
