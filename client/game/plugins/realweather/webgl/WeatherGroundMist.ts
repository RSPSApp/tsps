import { PicoGL, type DrawCall, type Texture } from "picogl";

import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import { resolveHeightSamplePlaneForLocal } from "../../../scene/PlaneResolver";
import { isRoofedTile, type AtmosphereFrame } from "../WeatherAtmosphere";
import type { WeatherOptions } from "../WeatherConfig";
import { fogBarrierAt } from "../WeatherFogTerrain";
import { FAR_MIST_SIZE, WeatherMistDistance } from "../WeatherMistDistance";
import { WEATHER_MIST_SIZE, WEATHER_MIST_SPAN } from "./WeatherGroundMistShader";
import { WeatherMistFluid, type MistStroke } from "./WeatherMistFluid";

const ACTOR_FINE_UNITS = 128;
const TERRAIN_CELL = WEATHER_MIST_SPAN / WEATHER_MIST_SIZE;
const STEP_MS = 1000 / 30;
const SETTLING_MS = 8000;
const MAX_STIRRERS = 16;

type ActorPosition = { x: number; z: number; time: number };

/** Terrain, actor motion and the local shallow mist field for the WebGL volume. */
export class WeatherGroundMist {
    private readonly data = new Float32Array(WEATHER_MIST_SIZE ** 2 * 4);
    private readonly region = new Float32Array(4);
    private readonly boundsY = new Float32Array(2);
    private readonly emptyRegion = new Float32Array(4);
    private readonly center = new Float32Array(2);
    private readonly farMist = new WeatherMistDistance();
    private coverage = 1;
    private readonly history = new Map<string, ActorPosition>();
    private terrainTexture?: Texture;
    private farTerrainTexture?: Texture;
    private fluidTexture?: Texture;
    private fluid?: WeatherMistFluid;
    private instanceTemplate?: object | null;
    private plane = -1;
    private lastTerrain = -Infinity;
    private lastStep = -Infinity;
    private lastStirred = -Infinity;

    constructor(private readonly renderer: WebGLOsrsRenderer) {}

    update(frame: AtmosphereFrame, options: WeatherOptions, now: number): boolean {
        const strength = options.weather && options.interactiveFog && frame.surface ? frame.groundFogWeight : 0;
        this.region[3] = strength;
        this.coverage = frame.groundFogCoverage;
        if (strength < 0.002) {
            if (this.plane >= 0) this.reset();
            return false;
        }

        const { renderer } = this;
        const [x, z] = renderer.playerPosUni;
        const plane = renderer.getPlayerRawPlane();
        this.center.set([x, z]);
        const distantWorld = !renderer.instanceActive && renderer.osrsClient.clientPlugins.scenerySettings?.();
        const distance = distantWorld ? renderer.getFrameRenderDistanceTiles() : 0;
        if (this.farMist.update(renderer.mapManager, x, z, plane, distance, now)) {
            this.farTerrainTexture ??= renderer.app.createTexture2D(FAR_MIST_SIZE, FAR_MIST_SIZE, {
                internalFormat: PicoGL.RG32F, type: PicoGL.FLOAT,
                minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
            });
            this.farTerrainTexture.data(this.farMist.data);
        }
        const centerStep = TERRAIN_CELL * 3;
        const originX = Math.floor(x / centerStep) * centerStep - WEATHER_MIST_SPAN / 2;
        const originZ = Math.floor(z / centerStep) * centerStep - WEATHER_MIST_SPAN / 2;
        const height = Math.fround(Math.max(0.24, options.groundMist) * 1.6);
        const low = options.reducedEffects || options.quality === "Low";
        const high = !low && options.quality === "High";
        const size = high ? 80 : low ? 48 : 64;
        const gridChanged = this.fluid?.size !== size;
        const sceneChanged = gridChanged || plane !== this.plane || this.instanceTemplate !== renderer.instanceTemplateChunks ||
            Math.abs(originX - this.region[0]) > WEATHER_MIST_SPAN / 2 || Math.abs(originZ - this.region[1]) > WEATHER_MIST_SPAN / 2;
        if (sceneChanged) {
            this.clearMotion();
            this.instanceTemplate = renderer.instanceTemplateChunks;
            this.plane = plane;
        }
        if (gridChanged) {
            this.fluid = new WeatherMistFluid(size, low ? 0.75 : 0.5, high ? 16 : low ? 8 : 12);
            this.fluidTexture?.delete();
            this.fluidTexture = renderer.app.createTexture2D(size, size, {
                internalFormat: PicoGL.RGBA8, type: PicoGL.UNSIGNED_BYTE,
                minFilter: PicoGL.LINEAR, magFilter: PicoGL.LINEAR,
                wrapS: PicoGL.CLAMP_TO_EDGE, wrapT: PicoGL.CLAMP_TO_EDGE,
            });
        }
        const fluid = this.fluid!;
        const changedRegion = originX !== this.region[0] || originZ !== this.region[1];
        if (sceneChanged || changedRegion || height !== this.region[2] || now - this.lastTerrain >= 650) {
            this.region.set([originX, originZ, height, strength]);
            this.sampleTerrain(originX, originZ, height);
            fluid.sync(originX + WEATHER_MIST_SPAN * 0.5, originZ + WEATHER_MIST_SPAN * 0.5, this.sampleFloor, sceneChanged);
            this.fluidTexture!.data(fluid.pixels);
            this.lastTerrain = now;
        }

        if (now - this.lastStep >= STEP_MS) {
            const dt = Math.min(0.07, (now - this.lastStep) / 1000);
            this.lastStep = now;
            const strokes = this.collectStrokes(x, z, plane, now, fluid.region, low ? 8 : MAX_STIRRERS);
            if (strokes.length > 0) this.lastStirred = now;
            if (now - this.lastStirred < SETTLING_MS) {
                fluid.step(dt, strokes);
                this.fluidTexture!.data(fluid.pixels);
            } else if (Number.isFinite(this.lastStirred)) {
                fluid.settle();
                this.fluidTexture!.data(fluid.pixels);
                this.lastStirred = -Infinity;
            }
        }
        return this.boundsY[0] < this.boundsY[1] || this.farMist.region[3] > 0;
    }

    private readonly sampleFloor = (worldX: number, worldZ: number, output: Float32Array, offset: number): void => {
        const map = this.renderer.getPreferredMapForWorldTile(Math.floor(worldX), Math.floor(worldZ));
        if (!map?.heightMapData.length) return;
        const localX = worldX - map.getRenderBaseWorldX();
        const localZ = worldZ - map.getRenderBaseWorldY();
        const tileX = Math.floor(localX), tileZ = Math.floor(localZ);
        const floorPlane = resolveHeightSamplePlaneForLocal(map, this.plane, tileX, tileZ);
        if (isRoofedTile(map, tileX, tileZ, floorPlane)) return;
        const floorY = this.renderer.sampleHeightAtExactPlane(worldX, worldZ, floorPlane);
        if (!Number.isFinite(floorY)) return;
        output[offset] = floorY;
        output[offset + 1] = 1;
        output[offset + 2] = fogBarrierAt(map, floorPlane, localX, localZ, floorY);
    };

    private sampleTerrain(x: number, z: number, height: number): void {
        let lower = Infinity;
        let upper = -Infinity;
        this.data.fill(0);
        for (let row = 0; row < WEATHER_MIST_SIZE; row++) {
            for (let col = 0; col < WEATHER_MIST_SIZE; col++) {
                const offset = (row * WEATHER_MIST_SIZE + col) * 4;
                this.sampleFloor(x + (col + 0.5) * TERRAIN_CELL, z + (row + 0.5) * TERRAIN_CELL, this.data, offset);
                if (this.data[offset + 1] <= 0) continue;
                lower = Math.min(lower, this.data[offset]);
                upper = Math.max(upper, this.data[offset]);
            }
        }
        this.boundsY[0] = Number.isFinite(lower) ? lower - height * 1.72 : 0;
        this.boundsY[1] = Number.isFinite(upper) ? upper + 0.17 : 0;
        this.terrainTexture ??= this.renderer.app.createTexture2D(WEATHER_MIST_SIZE, WEATHER_MIST_SIZE, {
            internalFormat: PicoGL.RGBA32F, type: PicoGL.FLOAT,
            minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
        });
        this.terrainTexture.data(this.data);
    }

    private collectStrokes(
        x: number, z: number, plane: number, now: number, region: Float32Array, limit: number,
    ): MistStroke[] {
        const { renderer } = this;
        const { playerEcs: players, npcEcs: npcs } = renderer.osrsClient;
        const seen = new Set<string>();
        const strokes: Array<MistStroke & { distance: number }> = [];
        const add = (key: string, fineX: number, fineZ: number, view: number) => {
            if (view >= 0) {
                const projected = renderer.projectDeckToWorld(view, fineX, fineZ);
                if (!projected) return;
                fineX = projected.x;
                fineZ = projected.y;
            }
            const px = fineX / ACTOR_FINE_UNITS;
            const pz = fineZ / ACTOR_FINE_UNITS;
            if (px < region[0] || pz < region[1] || px >= region[0] + region[2] || pz >= region[1] + region[2]) return;
            seen.add(key);
            const prior = this.history.get(key);
            this.history.set(key, { x: px, z: pz, time: now });
            if (!prior) return;
            const elapsed = (now - prior.time) / 1000;
            const travel = Math.hypot(px - prior.x, pz - prior.z);
            if (elapsed <= 0 || elapsed >= 0.25 || travel < 0.013 || travel > Math.max(0.21, elapsed * 8.5)) return;
            strokes.push({
                x: px, z: pz, fromX: prior.x, fromZ: prior.z, speed: Math.min(travel / elapsed, 5),
                distance: (px - x) ** 2 + (pz - z) ** 2,
            });
        };
        for (const id of players.getAllActiveIndices()) {
            if (players.getLevel(id) !== plane || players.getIsHidden(id)) continue;
            add(`p:${id}:${players.getServerIdForIndex(id)}`, players.getX(id), players.getY(id), players.getWorldViewId(id));
        }
        npcs.forEachActive(id => {
            if (npcs.getLevel(id) !== plane) return;
            add(`n:${id}:${npcs.getServerId(id)}:${npcs.getNpcTypeId(id)}`, npcs.getWorldX(id), npcs.getWorldY(id), npcs.getWorldViewId(id));
        });
        for (const key of this.history.keys()) {
            if (!seen.has(key)) this.history.delete(key);
        }
        strokes.sort((a, b) => a.distance - b.distance);
        if (strokes.length > limit) strokes.length = limit;
        return strokes;
    }

    bind(draw: DrawCall, fallback: Texture): void {
        draw.uniform("u_mistRegion", this.region)
            .uniform("u_mistRange", this.boundsY)
            .uniform("u_mistCoverage", this.coverage)
            .uniform("u_mistFlowRegion", this.fluid?.region ?? this.emptyRegion)
            .uniform("u_mistFarRegion", this.farMist.region)
            .uniform("u_mistCenter", this.center)
            .texture("u_mistGround", this.terrainTexture ?? fallback)
            .texture("u_mistFarGround", this.farTerrainTexture ?? fallback)
            .texture("u_mistFlow", this.fluidTexture ?? fallback);
    }

    private clearMotion(): void {
        this.history.clear();
        this.lastStep = -Infinity;
        this.lastStirred = -Infinity;
    }

    reset(): void {
        this.lastTerrain = -Infinity;
        this.plane = -1;
        this.farMist.reset();
        this.clearMotion();
    }

    dispose(): void {
        this.terrainTexture?.delete();
        this.farTerrainTexture?.delete();
        this.fluidTexture?.delete();
        this.clearMotion();
    }
}
