import { mat4 } from "gl-matrix";
import { GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GPU_TEXTURE_USAGE } from "../../../../render/webgpu/bindings";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import { resolveHeightSamplePlaneForLocal } from "../../../scene/PlaneResolver";
import { isRoofedTile, type AtmosphereFrame } from "../WeatherAtmosphere";
import type { WeatherOptions } from "../WeatherConfig";
import { fogBarrierAt } from "../WeatherFogTerrain";
import { FAR_MIST_SIZE, WeatherMistDistance } from "../WeatherMistDistance";
import type { WeatherFrameTargets } from "./WeatherFrame";
import { FOG_COMPUTE, FOG_RENDER } from "./WeatherFogShader";

const MAX_GRID = 128;
const SPAN = 48;
const TERRAIN_SPAN = 80;
const MAX_NEARBY_ACTORS = 24;
const SIMULATION_INTERVAL_MS = 50;
const TERRAIN_REFRESH_MS = 1500;
const STEPS = ["obstacles", "recenter", "advect", "vorticity", "divergence", "pressure", "project"] as const;

type Pipelines = Record<typeof STEPS[number], GPUComputePipeline>;
type ActorPosition = { x: number; z: number; time: number };

const STORAGE = GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST;

/** A world-anchored, shallow fog simulation derived from RealismPS. */
export class WeatherFog {
    private readonly uniform: GPUBuffer;
    private readonly fields: GPUBuffer[];
    private readonly flowCoordinates: GPUBuffer[];
    private readonly pressure: GPUBuffer[];
    private readonly terrain: GPUTexture;
    private readonly terrainView: GPUTextureView;
    private readonly farMist = new WeatherMistDistance();
    private readonly farTerrain: GPUTexture;
    private readonly farTerrainView: GPUTextureView;
    private readonly actors: GPUBuffer;
    private readonly openness: GPUBuffer;
    private readonly renderLayout: GPUBindGroupLayout;
    private readonly computeGroups: GPUBindGroup[][];
    private readonly data = new Float32Array(64);
    private readonly terrainData = new Float32Array(MAX_GRID * MAX_GRID * 4);
    private readonly actorData = new Float32Array((MAX_NEARBY_ACTORS + 1) * 4);
    private readonly actorHistory = new Map<string, ActorPosition>();
    private readonly terrainCoverage = new Map<string, { since: number; seen: number }>();
    private readonly emptyPressure = new Float32Array(MAX_GRID * MAX_GRID);
    private readonly inverseProjection = mat4.create();
    private pipelines?: Pipelines;
    private render?: GPURenderPipeline;
    private renderGroups?: GPUBindGroup[];
    private depth?: GPUTexture;
    private coverageGeneration = 0;
    private sceneStartedAt = 0;
    private currentField = 0;
    private grid = 64;
    private originX = NaN;
    private originZ = NaN;
    private plane = -1;
    private instanceLayout?: object | null;
    private last = -Infinity;
    private lastTerrain = -Infinity;
    private previousX = NaN;
    private previousZ = NaN;
    private disposed = false;

    constructor(private readonly device: GPUDevice, format: GPUTextureFormat) {
        this.uniform = device.createBuffer({
            label: "Real Weather fog uniforms",
            size: this.data.byteLength,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
        });
        this.fields = [0, 1].map(() => device.createBuffer({
            label: "Real Weather fog field",
            size: MAX_GRID * MAX_GRID * 16,
            usage: STORAGE,
        }));
        this.flowCoordinates = [0, 1].map(() => device.createBuffer({
            label: "Real Weather fog advected coordinates",
            size: MAX_GRID * MAX_GRID * 16,
            usage: STORAGE,
        }));
        this.pressure = [0, 1].map(() => device.createBuffer({
            label: "Real Weather fog pressure",
            size: MAX_GRID * MAX_GRID * 4,
            usage: STORAGE,
        }));
        this.actors = device.createBuffer({
            label: "Real Weather fog actors",
            size: this.actorData.byteLength,
            usage: STORAGE,
        });
        this.openness = device.createBuffer({
            label: "Real Weather fog obstacles",
            size: MAX_GRID * MAX_GRID * 4,
            usage: STORAGE,
        });
        this.terrain = device.createTexture({
            label: "Real Weather fog terrain",
            size: [MAX_GRID, MAX_GRID],
            format: "rgba32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        this.terrainView = this.terrain.createView();
        this.farTerrain = device.createTexture({
            label: "Real Weather distant mist terrain",
            size: [FAR_MIST_SIZE, FAR_MIST_SIZE],
            format: "rg32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        this.farTerrainView = this.farTerrain.createView();

        const compute = GPU_SHADER_STAGE.COMPUTE;
        const computeLayout = device.createBindGroupLayout({ entries: [
            { binding: 0, visibility: compute, buffer: { type: "uniform" } },
            { binding: 1, visibility: compute, buffer: { type: "read-only-storage" } },
            { binding: 2, visibility: compute, buffer: { type: "storage" } },
            { binding: 3, visibility: compute, buffer: { type: "read-only-storage" } },
            { binding: 4, visibility: compute, buffer: { type: "storage" } },
            { binding: 5, visibility: compute, texture: { sampleType: "unfilterable-float" } },
            { binding: 6, visibility: compute, buffer: { type: "read-only-storage" } },
            { binding: 7, visibility: compute, buffer: { type: "storage" } },
            { binding: 8, visibility: compute, buffer: { type: "read-only-storage" } },
            { binding: 9, visibility: compute, buffer: { type: "storage" } },
        ] });
        const module = device.createShaderModule({ code: FOG_COMPUTE, label: "Real Weather fog simulation" });
        const layout = device.createPipelineLayout({ bindGroupLayouts: [computeLayout] });
        const simulation = Promise.all(STEPS.map(entryPoint => device.createComputePipelineAsync({
            label: `Real Weather fog ${entryPoint}`,
            layout,
            compute: { module, entryPoint },
        })));
        this.computeGroups = [0, 1].map(field => [0, 1].map(pressure => device.createBindGroup({
            layout: computeLayout,
            entries: [
                { binding: 0, resource: { buffer: this.uniform } },
                { binding: 1, resource: { buffer: this.fields[field] } },
                { binding: 2, resource: { buffer: this.fields[1 - field] } },
                { binding: 3, resource: { buffer: this.pressure[pressure] } },
                { binding: 4, resource: { buffer: this.pressure[1 - pressure] } },
                { binding: 5, resource: this.terrainView },
                { binding: 6, resource: { buffer: this.flowCoordinates[field] } },
                { binding: 7, resource: { buffer: this.flowCoordinates[1 - field] } },
                { binding: 8, resource: { buffer: this.actors } },
                { binding: 9, resource: { buffer: this.openness } },
            ],
        })));
        const fragment = GPU_SHADER_STAGE.FRAGMENT;
        this.renderLayout = device.createBindGroupLayout({ entries: [
            { binding: 0, visibility: fragment, buffer: { type: "uniform" } },
            { binding: 1, visibility: fragment, buffer: { type: "read-only-storage" } },
            { binding: 2, visibility: fragment, texture: { sampleType: "unfilterable-float" } },
            { binding: 3, visibility: fragment, texture: { sampleType: "depth" } },
            { binding: 4, visibility: fragment, buffer: { type: "read-only-storage" } },
            { binding: 5, visibility: fragment, texture: { sampleType: "unfilterable-float" } },
        ] });
        const renderModule = device.createShaderModule({ code: FOG_RENDER, label: "Real Weather fog volume" });
        const volume = device.createRenderPipelineAsync({
            label: "Real Weather interactive fog",
            layout: device.createPipelineLayout({ bindGroupLayouts: [this.renderLayout] }),
            vertex: { module: renderModule, entryPoint: "vs_fog" },
            fragment: { module: renderModule, entryPoint: "fs_fog", targets: [{
                format,
                blend: {
                    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
                    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
                },
            }] },
            primitive: { topology: "triangle-list" },
        });
        Promise.all([simulation, volume]).then(([pipelines, render]) => {
            if (this.disposed) return;
            this.pipelines = Object.fromEntries(STEPS.map((entry, i) => [entry, pipelines[i]])) as Pipelines;
            this.render = render;
        }).catch(error => console.warn("Real Weather: interactive fog unavailable", error));
    }

    encode(
        renderer: WebGPURenderer,
        encoder: GPUCommandEncoder,
        frame: WeatherFrameTargets,
        weather: AtmosphereFrame,
        options: WeatherOptions,
        fogColor: readonly number[],
    ): void {
        if (this.disposed || !this.pipelines || !this.render) return;
        const strength = weather.groundFogWeight;
        if (!options.weather || !options.interactiveFog || !weather.surface || strength < 0.001) {
            this.originX = NaN;
            this.actorHistory.clear();
            this.farMist.reset();
            return;
        }
        if (frame.clip.width <= 0 || frame.clip.height <= 0) return;

        const { now } = frame;
        const [x, z] = renderer.playerPosUni;
        const plane = renderer.getPlayerRawPlane();
        const camera = renderer.osrsClient.camera;
        if (!mat4.invert(this.inverseProjection, camera.projectionMatrix)) return;
        const distantWorld = !renderer.instanceActive && renderer.osrsClient.clientPlugins.scenerySettings?.();
        const distance = distantWorld ? renderer.resolveEffectiveRenderDistanceTiles(0) : 0;
        if (this.farMist.update(renderer.mapManager, x, z, plane, distance, now)) {
            this.device.queue.writeTexture({ texture: this.farTerrain }, this.farMist.data,
                { bytesPerRow: FAR_MIST_SIZE * 8 }, [FAR_MIST_SIZE, FAR_MIST_SIZE]);
        }

        const offset = Math.hypot(x - this.originX - SPAN / 2, z - this.originZ - SPAN / 2);
        const low = options.reducedEffects || options.quality === "Low";
        const high = !low && options.quality === "High";
        const grid = high ? MAX_GRID : low ? 32 : 64;
        const reset = !Number.isFinite(this.originX) || plane !== this.plane || offset > SPAN / 2
            || this.instanceLayout !== renderer.instanceTemplateChunks
            || this.grid !== grid || Math.hypot(x - this.previousX, z - this.previousZ) > 4
            || now - this.last > 1200;
        this.grid = grid;
        const cell = SPAN / grid;
        const recenter = reset || offset > 3;
        let shiftX = 0;
        let shiftZ = 0;
        if (recenter) {
            // Move by whole cells so the overlap preserves density, momentum and wakes.
            const originX = Math.floor((x - SPAN / 2) / cell) * cell;
            const originZ = Math.floor((z - SPAN / 2) / cell) * cell;
            if (!reset) {
                shiftX = (originX - this.originX) / cell;
                shiftZ = (originZ - this.originZ) / cell;
            }
            this.originX = originX;
            this.originZ = originZ;
            this.plane = plane;
            this.instanceLayout = renderer.instanceTemplateChunks;
            if (reset) {
                this.previousX = x;
                this.previousZ = z;
                this.sceneStartedAt = now;
                this.actorHistory.clear();
                this.terrainCoverage.clear();
            }
        }

        const terrainCell = TERRAIN_SPAN / grid;
        const terrainX = Math.floor((this.originX + SPAN / 2 - TERRAIN_SPAN / 2) / terrainCell) * terrainCell;
        const terrainZ = Math.floor((this.originZ + SPAN / 2 - TERRAIN_SPAN / 2) / terrainCell) * terrainCell;
        if (recenter || now - this.lastTerrain > TERRAIN_REFRESH_MS) {
            this.updateTerrain(renderer, terrainX, terrainZ, terrainCell, plane, now);
        }
        if (recenter) {
            for (const pressure of this.pressure) this.device.queue.writeBuffer(pressure, 0, this.emptyPressure);
        }

        const dt = reset ? 0.05 : Math.min(0.1, Math.max(0.001, (now - this.last) / 1000));
        const sceneFade = 1 - Math.exp(-Math.max(0, now - this.sceneStartedAt) / 1300);
        const sun = weather.night > 0.55 ? weather.moonDirection : weather.sunDirection;
        this.data.set(this.inverseProjection, 0);
        this.data.set([high ? 24 : low ? 8 : 16, frame.linearColor ? 1 : 0, x, z], 16);
        this.data.set([this.originX, this.originZ, SPAN, grid], 20);
        this.data.set([dt, now / 1000, strength * sceneFade, Math.max(0.24, options.groundMist) * 1.6], 24);
        this.data.set(fogColor, 28);
        this.data[31] = weather.groundFogCoverage;
        this.data.set([sun[0], -sun[1], sun[2], weather.flash], 36);
        this.data.set([terrainX, terrainZ, TERRAIN_SPAN, grid], 40);
        this.data.set(camera.cameraMatrix, 44);
        this.data.set(this.farMist.region, 60);

        const advance = recenter || now - this.last >= SIMULATION_INTERVAL_MS;
        const actorCount = advance ? this.updateActors(renderer, x, z, plane, now, low) : this.data[35];
        this.data.set([shiftX, shiftZ, reset ? 1 : 0, actorCount], 32);
        this.device.queue.writeBuffer(this.uniform, 0, this.data);

        if (advance) {
            const pass = encoder.beginComputePass({ label: "Real Weather fog simulation" });
            const dispatch = (pipeline: GPUComputePipeline, field: number, pressure = 0) => {
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, this.computeGroups[field][pressure]);
                pass.dispatchWorkgroups(grid / 8, grid / 8);
            };
            dispatch(this.pipelines.obstacles, this.currentField);
            if (recenter) {
                dispatch(this.pipelines.recenter, this.currentField);
                this.currentField = 1 - this.currentField;
            }
            dispatch(this.pipelines.advect, this.currentField);
            dispatch(this.pipelines.vorticity, 1 - this.currentField);
            dispatch(this.pipelines.divergence, this.currentField);
            const iterations = high ? 8 : low ? 4 : 6;
            for (let i = 0; i < iterations; i++) {
                dispatch(this.pipelines.pressure, 1 - this.currentField, i % 2);
            }
            dispatch(this.pipelines.project, 1 - this.currentField);
            pass.end();
            this.last = now;
            this.previousX = x;
            this.previousZ = z;
        }

        if (this.depth !== frame.depthTexture || !this.renderGroups) {
            this.depth = frame.depthTexture;
            this.renderGroups = this.fields.map((buffer, index) => this.device.createBindGroup({
                layout: this.renderLayout,
                entries: [
                    { binding: 0, resource: { buffer: this.uniform } },
                    { binding: 1, resource: { buffer } },
                    { binding: 2, resource: this.terrainView },
                    { binding: 3, resource: frame.depthView },
                    { binding: 4, resource: { buffer: this.flowCoordinates[index] } },
                    { binding: 5, resource: this.farTerrainView },
                ],
            }));
        }
        const pass = encoder.beginRenderPass({
            label: "Real Weather ground fog",
            colorAttachments: [{ view: frame.colorView, loadOp: "load", storeOp: "store" }],
        });
        pass.setScissorRect(frame.clip.x, frame.clip.y, frame.clip.width, frame.clip.height);
        pass.setPipeline(this.render);
        pass.setBindGroup(0, this.renderGroups[this.currentField]);
        pass.draw(3);
        pass.end();
    }

    private updateTerrain(
        renderer: WebGPURenderer, terrainX: number, terrainZ: number, cell: number, plane: number, now: number,
    ): void {
        const grid = this.grid;
        const generation = ++this.coverageGeneration;
        for (let j = 0; j < grid; j++) {
            for (let i = 0; i < grid; i++) {
                const x = terrainX + (i + 0.5) * cell;
                const z = terrainZ + (j + 0.5) * cell;
                const index = (j * grid + i) * 4;
                const map = renderer.mapManager.getMapForWorldTile(Math.floor(x), Math.floor(z));
                const localX = x - (map?.getRenderBaseWorldX() ?? 0);
                const localZ = z - (map?.getRenderBaseWorldY() ?? 0);
                const floorPlane = map && resolveHeightSamplePlaneForLocal(map, plane, Math.floor(localX), Math.floor(localZ));
                const height = map?.sampleHeightAtExactPlane(x, z, floorPlane ?? plane) ?? 0;
                const open = !!map && floorPlane !== undefined && Number.isFinite(height) &&
                    !isRoofedTile(map, Math.floor(localX), Math.floor(localZ), floorPlane);
                const key = `${Math.floor(x)}:${Math.floor(z)}`;
                let coverage = this.terrainCoverage.get(key);
                if (open) {
                    if (!coverage) {
                        coverage = { since: now, seen: generation };
                        this.terrainCoverage.set(key, coverage);
                    }
                    coverage.seen = generation;
                }
                this.terrainData[index] = Number.isFinite(height) ? height : 0;
                this.terrainData[index + 1] = open && coverage ? coverage.since / 1000 + 1 : 0;
                this.terrainData[index + 2] = open ? fogBarrierAt(map, floorPlane, localX, localZ, height) : 0;
            }
        }
        for (const [key, coverage] of this.terrainCoverage) {
            if (coverage.seen !== generation) this.terrainCoverage.delete(key);
        }
        this.device.queue.writeTexture({ texture: this.terrain }, this.terrainData, { bytesPerRow: grid * 16 }, [grid, grid]);
        this.lastTerrain = now;
    }

    private updateActors(renderer: WebGPURenderer, x: number, z: number, plane: number, now: number, low: boolean): number {
        const bodies: Array<{ key: string; x: number; z: number; distance: number }> = [];
        const client = renderer.osrsClient;
        const addActor = (key: string, fineX: number, fineZ: number, view: number) => {
            if (view >= 0) {
                const projected = renderer.projectDeckToWorld(view, fineX, fineZ);
                if (!projected) return;
                fineX = projected.x;
                fineZ = projected.y;
            }
            const px = fineX / 128;
            const pz = fineZ / 128;
            const distance = (px - x) ** 2 + (pz - z) ** 2;
            if (Number.isFinite(distance) && distance < 16 ** 2) {
                bodies.push({ key, x: px, z: pz, distance });
            }
        };
        const npcs = client.npcEcs;
        npcs?.forEachActive(id => {
            if (npcs.getLevel(id) !== plane) return;
            const key = `npc:${npcs.getServerId(id)}:${id}:${npcs.getNpcTypeId(id)}`;
            addActor(key, npcs.getWorldX(id), npcs.getWorldY(id), npcs.getWorldViewId(id));
        });
        const players = client.playerEcs;
        for (const id of players.getAllActiveIndices()) {
            const serverId = players.getServerIdForIndex(id);
            if (serverId === client.controlledPlayerServerId || players.getLevel(id) !== plane || players.getIsHidden(id)) continue;
            addActor(`player:${serverId}:${id}`, players.getX(id), players.getY(id), players.getWorldViewId(id));
        }
        bodies.sort((a, b) => a.distance - b.distance);
        bodies.length = Math.min(bodies.length, low ? 8 : MAX_NEARBY_ACTORS);
        bodies.unshift({ key: "player", x, z, distance: 0 });

        const retained = new Set<string>();
        bodies.forEach((body, index) => {
            const previous = this.actorHistory.get(body.key);
            const elapsed = previous ? (now - previous.time) / 1000 : 0;
            const deltaX = previous ? body.x - previous.x : 0;
            const deltaZ = previous ? body.z - previous.z : 0;
            const travel = Math.hypot(deltaX, deltaZ);
            const tracked = elapsed > 0 && elapsed < 0.32 && travel >= 0.025 && travel < Math.max(0.3, elapsed * 9);
            const scale = tracked ? Math.min(1 / elapsed, 4 / travel) : 0;
            const vx = deltaX * scale;
            const vz = deltaZ * scale;
            this.actorData.set([body.x, body.z, vx, vz], index * 4);
            this.actorHistory.set(body.key, { x: body.x, z: body.z, time: now });
            retained.add(body.key);
        });
        for (const key of this.actorHistory.keys()) {
            if (!retained.has(key)) this.actorHistory.delete(key);
        }
        this.device.queue.writeBuffer(this.actors, 0, this.actorData);
        return bodies.length;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.uniform.destroy();
        for (const buffer of [...this.fields, ...this.flowCoordinates, ...this.pressure]) buffer.destroy();
        this.terrain.destroy();
        this.farTerrain.destroy();
        this.actors.destroy();
        this.openness.destroy();
        this.actorHistory.clear();
        this.terrainCoverage.clear();
        this.renderGroups = undefined;
        this.depth = undefined;
    }
}
