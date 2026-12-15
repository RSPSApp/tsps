import { HD_OBJECT_LIGHTS_BY_ID, type HdObjectLightDefinition } from "./hdObjectLightData";
import type { HdOptions } from "./HdConfig";
import type { Model } from "../../../rs/model/Model";
import { HdEntityLights, type HdEntityLightHost, type HdLightCandidate, type HdLightOptions } from "./HdEntityLights";

export function hdLightSourceMask(options: HdLightOptions): number {
    return Number(options.objectLights !== false && options.objectLightStrength !== 0) | (Number(options.npcLights) << 1) | (Number(options.petLights) << 2) |
        (Number(options.thrallLights) << 3) | (Number(options.spotanimLights) << 4) | (Number(options.projectileLights) << 5);
}

/** Coloured flames/glass near a defined light's height; exclude dark wood and metal. */
export function isHdLightSourceFace(locId: number, model: Model, face: number): boolean {
    const lights = HD_OBJECT_LIGHTS_BY_ID[locId];
    if (!lights || (model.faceTextures?.[face] ?? -1) >= 0) return false;
    const hsl = model.faceColors[face];
    // shortcut: grey source faces need explicit material tags if new lamps use them.
    if (((hsl >> 7) & 7) < 3 || (hsl & 127) < 28) return false;
    const y = (model.verticesY[model.indices1[face]] + model.verticesY[model.indices2[face]]
        + model.verticesY[model.indices3[face]]) / 3;
    return lights.some(light => Math.abs(y + light.height) <= 50);
}

/** The slice of a map square collectHdLights reads, shared by WebGLMapSquare and WebGPUMapSquare. */
export interface HdLightsMap {
    getRenderBaseWorldX(): number;
    getRenderBaseWorldY(): number;
    tileLocOffsetsByLevel?: Uint32Array[];
    tileLocIdsByLevel?: Int32Array[];
    tileLocTypeRotByLevel?: Uint8Array[];
}

/** The slice of a renderer collectHdLights reads; both backends satisfy it. */
export interface HdLightsHost extends HdEntityLightHost {
    mapManager: HdEntityLightHost["mapManager"] & { visibleMapCount: number; visibleMaps: ReadonlyArray<HdLightsMap> };
    osrsClient: HdEntityLightHost["osrsClient"] & { locTypeLoader: { load(id: number): { sizeX: number; sizeY: number } } };
}

const ABSOLUTE_ALIGNMENTS = ["NORTH", "NORTHEAST", "EAST", "SOUTHEAST", "SOUTH", "SOUTHWEST", "WEST", "NORTHWEST"];
const RELATIVE_ALIGNMENTS = ["BACK", "BACKLEFT", "LEFT", "FRONTLEFT", "FRONT", "FRONTRIGHT", "RIGHT", "BACKRIGHT"];

export function hdLightOffset(alignment: string, rotation: number, width: number, length: number): [number, number] {
    const name = alignment.replace("_CORNER", "");
    const relative = RELATIVE_ALIGNMENTS.indexOf(name);
    const absolute = ABSOLUTE_ALIGNMENTS.indexOf(name);
    if (relative < 0 && absolute < 0) return [0, 0];
    const angle = (relative >= 0 ? relative + rotation * 2 : absolute) * Math.PI / 4;
    const radius = alignment.endsWith("_CORNER") ? Math.hypot(width, length) / 2 : width / 2;
    return [radius * Math.sin(angle), radius * Math.cos(angle) * length / width];
}

export function animateHdLight(light: HdObjectLightDefinition, seed: number, time: number): number {
    const range = Math.max(0, light.range) / 100;
    if (light.type === "PULSE" && light.duration > 0) {
        const phase = ((time + (seed & 2047)) % light.duration) / light.duration;
        return 1 - range + (1 - Math.abs(phase * 2 - 1)) * range * 2;
    }
    if (light.type === "FLICKER") {
        const t = ((time + (seed & 32767)) % 60000) * Math.PI * 2 / 60000;
        const wave = (Math.cos(11 * t) ** 2 + Math.cos(17 * t) ** 4 + Math.cos(23 * t) ** 6 +
            Math.cos(31 * t) ** 2 + Math.cos(71 * t) ** 2 / 3 + Math.cos(151 * t) ** 2 / 7) / 4.335;
        return 1 - range + wave * range * 2;
    }
    return 1;
}

const nearestFirst = (a: HdLightCandidate, b: HdLightCandidate) => a.distance - b.distance;

function collectMapLights(host: HdLightsHost, map: HdLightsMap, plane: number, candidates: HdLightCandidate[], range = 16): void {
    const playerX = host.playerPosUni[0];
    const playerZ = host.playerPosUni[1];
    const offsets = map.tileLocOffsetsByLevel?.[plane];
    const ids = map.tileLocIdsByLevel?.[plane];
    const rotations = map.tileLocTypeRotByLevel?.[plane];
    if (!offsets || !ids) return;
    const baseX = map.getRenderBaseWorldX();
    const baseZ = map.getRenderBaseWorldY();
    const minX = Math.max(0, Math.floor(playerX - baseX - range));
    const maxX = Math.min(63, Math.ceil(playerX - baseX + range));
    const minZ = Math.max(0, Math.floor(playerZ - baseZ - range));
    const maxZ = Math.min(63, Math.ceil(playerZ - baseZ + range));
    for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
        const tile = z * 64 + x;
        for (let i = offsets[tile]; i < offsets[tile + 1]; i++) {
            const definitions = HD_OBJECT_LIGHTS_BY_ID[ids[i]];
            if (!definitions) continue;
            const loc = host.osrsClient.locTypeLoader.load(ids[i]);
            const rotation = (rotations?.[i] ?? 0) >> 6;
            const width = rotation & 1 ? loc.sizeY : loc.sizeX;
            const length = rotation & 1 ? loc.sizeX : loc.sizeY;
            for (const light of definitions) {
                const [offsetX, offsetZ] = hdLightOffset(light.alignment, rotation, width, length);
                const lx = baseX + x + width / 2 + offsetX;
                const lz = baseZ + z + length / 2 + offsetZ;
                const height = host.sampleHeightAtExactPlane(lx, lz, plane);
                candidates.push({
                    x: lx, y: height - light.height / 128, z: lz, light, object: true, seed: ids[i] ^ (x << 7) ^ z,
                    distance: (lx - playerX) ** 2 + (lz - playerZ) ** 2,
                });
            }
        }
    }
}

function writeLights(candidates: HdLightCandidate[], positions: Float32Array, colors: Float32Array, time: number,
    limit = positions.length / 4, options?: HdLightOptions): number {
    // Match the source's nearest-light budget, bounded by the shader's uniform capacity.
    candidates.sort(nearestFirst);
    const count = Math.min(limit, candidates.length);
    const objectRange = (options?.objectLightRange ?? 100) / 100;
    const objectStrength = (options?.objectLightStrength ?? 100) / 100;
    for (let i = 0; i < count; i++) {
        const candidate = candidates[i], light = candidate.light;
        const animation = animateHdLight(light, candidate.seed, time);
        const offset = i * 4;
        positions[offset] = candidate.x;
        positions[offset + 1] = candidate.y;
        positions[offset + 2] = candidate.z;
        positions[offset + 3] = Math.max(0.5, light.radius / 128 * animation * (candidate.object ? objectRange : 1));
        colors[offset] = light.color[0];
        colors[offset + 1] = light.color[1];
        colors[offset + 2] = light.color[2];
        colors[offset + 3] = light.strength / 16 * animation * (candidate.fade ?? 1) * (candidate.object ? objectStrength : 1);
    }
    return count;
}

/** Stateless collector retained for callers without map-change notifications. */
export function collectHdLights(host: HdLightsHost, positions: Float32Array, colors: Float32Array, time: number): number {
    const candidates: HdLightCandidate[] = [];
    const plane = host.getPlayerRawPlane();
    for (let m = 0; m < host.mapManager.visibleMapCount; m++) {
        collectMapLights(host, host.mapManager.visibleMaps[m], plane, candidates);
    }
    return writeLights(candidates, positions, colors, time);
}

/** Static locations are independent of flicker/pulse time and of camera-driven map ordering. */
export class HdLights {
    private readonly maps = new Map<HdLightsMap, { revision: number; x: number; z: number; plane: number;
        limit: number; range: number; seen: number; candidates: HdLightCandidate[] }>();
    private readonly candidates: HdLightCandidate[] = [];
    private readonly entities = new HdEntityLights();
    private generation = 0;

    collect(host: HdLightsHost, positions: Float32Array, colors: Float32Array, time: number, revision: number,
        options?: HdLightOptions, now?: number, limit = positions.length / 4, range = 16, plane = host.getPlayerRawPlane()): number {
        const generation = ++this.generation;
        const x = host.playerPosUni[0], z = host.playerPosUni[1];
        const objectRange = Math.ceil(range * Math.max(1, (options?.objectLightRange ?? 100) / 100));
        const cacheX = objectRange > 16 ? Math.floor(x) : x;
        const cacheZ = objectRange > 16 ? Math.floor(z) : z;
        let count = 0;
        for (let m = 0; options?.objectLights !== false && options?.objectLightStrength !== 0 && m < host.mapManager.visibleMapCount; m++) {
            const map = host.mapManager.visibleMaps[m];
            let input = this.maps.get(map);
            if (!input || input.revision !== revision || input.x !== cacheX || input.z !== cacheZ ||
                input.plane !== plane || input.limit !== limit || input.range !== objectRange) {
                const candidates: HdLightCandidate[] = [];
                collectMapLights(host, map, plane, candidates, objectRange > 16 ? objectRange + 1 : objectRange);
                candidates.sort(nearestFirst);
                // Retain only the global shader budget per map, including its array storage.
                input = { revision, x: cacheX, z: cacheZ, plane, limit, range: objectRange, seen: generation,
                    candidates: candidates.length > limit ? candidates.slice(0, limit) : candidates };
                this.maps.set(map, input);
            } else input.seen = generation;
            // Preserve the current map order for equal-distance lights, as the uncached scan does.
            for (const candidate of input.candidates) {
                if (objectRange > 16) candidate.distance = (candidate.x - x) ** 2 + (candidate.z - z) ** 2;
                this.candidates[count++] = candidate;
            }
        }
        this.candidates.length = count;
        for (const map of this.maps.keys()) if (this.maps.get(map)!.seen !== generation) this.maps.delete(map);
        if (options) this.entities.collect(host, options, this.candidates, now ?? performance.now(), hdLightOffset, range, plane);
        return writeLights(this.candidates, positions, colors, time, limit, options);
    }

    dispose(): void {
        this.maps.clear();
        this.entities.clear();
        this.candidates.length = 0;
    }
}

/** The personal light has its own shader uniforms so scenery/NPC light budgets never evict it. */
export function writeHdPlayerLight(host: Pick<HdLightsHost, "playerPosUni" | "sampleHeightAtExactPlane">,
    options: Pick<HdOptions, "playerLight" | "playerLightStrength" | "playerLightRange" | "playerLightFadeStart">,
    plane: number, active: boolean, out: Float32Array): void {
    out.fill(0);
    if (!active || !options.playerLight || options.playerLightStrength <= 0) return;
    const x = host.playerPosUni[0], z = host.playerPosUni[1];
    const y = host.sampleHeightAtExactPlane(x, z, plane) - 1.25;
    if (![x, y, z].every(Number.isFinite)) return;
    out.set([x, y, z, options.playerLightRange, options.playerLightStrength / 100, options.playerLightFadeStart / 100]);
}
