import { getMapSquareId } from "../../../../rs/map/MapFileIndex";
import { GPU_BUFFER_USAGE, GPU_SHADER_STAGE, SCENE_DEPTH_FORMAT } from "../../../../render/webgpu/bindings";
import { resolveWebGPURenderDistance } from "../../../../render/webgpu/frameConfig";
import type { WebGPUMapSquare } from "../../../../render/webgpu/WebGPUMapSquare";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import { resolveHeightSamplePlaneForLocal } from "../../../scene/PlaneResolver";
import { ambientMotesActive, AMBIENT_MOTE_DRAW_VERTEX, AMBIENT_MOTE_STRIDE, WeatherAmbientMotes } from "../WeatherAmbientMotes";
import { isRoofedTile, weatherHash, type AtmosphereFrame } from "../WeatherAtmosphere";
import { regionAllowsWeather } from "../WeatherClimate";
import type { WeatherOptions } from "../WeatherConfig";
import {
    blowingSnow, DISTANT_SNOW_STRIDE, DistantSnowField, DUST_PARTICLE_BIT, HAIL_PARTICLE_BIT,
    LOCAL_PRECIPITATION_RADIUS, particleClimateAt, rainParticleDensity, SNOW_PARTICLE_BIT, SnowFallClock,
} from "../WeatherParticleField";
import { WeatherWindTrails, windTrailsActive, WIND_TRAIL_STRIDE } from "../WeatherWindTrails";
import type { WeatherFrameTargets } from "./WeatherFrame";
import { PRECIPITATION_FOOTPRINT_RADIUS, WEATHER_PARTICLES_WGSL } from "./WeatherParticlesShader";

const EMITTER_RADIUS = LOCAL_PRECIPITATION_RADIUS;
const EMITTER_SPAN = EMITTER_RADIUS * 2 + 1;
const SHELTER_BORDER = Math.ceil(PRECIPITATION_FOOTPRINT_RADIUS);
const SHELTER_SPAN = EMITTER_SPAN + SHELTER_BORDER * 2;
const MAX_DENSITY = 3;
const EMITTER_STRIDE = 4;
const BOLT_STRIDE = 8;
const BOLT_STEPS = 14;
const BOLT_FORKS = [5, 8, 10, 12];
const FORK_STEPS = 4;

type Point = readonly [x: number, y: number, z: number];

function emitterDensity(quality: WeatherOptions["quality"]): number {
    switch (quality) {
        case "Low": return 1;
        case "High": return MAX_DENSITY;
        default: return 2;
    }
}

/** Draws precipitation and lightning against the depth produced by the active world renderer. */
export class WeatherPrecipitation {
    private readonly device: GPUDevice;
    private readonly uniform: GPUBuffer;
    private readonly regionBuffer: GPUBuffer;
    private readonly emitterBuffer: GPUBuffer;
    private readonly distantBuffer: GPUBuffer;
    private readonly boltBuffer: GPUBuffer;
    private readonly trailBuffer: GPUBuffer;
    private readonly ambientBuffer: GPUBuffer;
    private readonly group: GPUBindGroup;
    private readonly particles: GPURenderPipeline;
    private readonly bolts: GPURenderPipeline;
    private readonly data = new Float32Array(56);
    private readonly roots = new Float32Array(EMITTER_SPAN * EMITTER_SPAN * MAX_DENSITY * EMITTER_STRIDE);
    private readonly distant = new DistantSnowField();
    private readonly snowClock = new SnowFallClock();
    private readonly trails = new WeatherWindTrails();
    private readonly ambient = new WeatherAmbientMotes();
    private readonly boltVertices = new Float32Array((BOLT_STEPS + BOLT_FORKS.length * FORK_STEPS) * BOLT_STRIDE);
    private readonly shelter = new Uint8Array(SHELTER_SPAN * SHELTER_SPAN);
    private readonly regionData = new Uint32Array(SHELTER_SPAN * SHELTER_SPAN);
    private regionChecks = 0;
    private regionStartX = 0;
    private regionStartZ = 0;
    private emitterCount = 0;
    private boltCount = 0;
    private boltSeed?: number;
    private emitterKey = "";
    private templateChunks?: WebGPURenderer["instanceTemplateChunks"];
    private maps: WebGPUMapSquare[] = [];

    constructor(device: GPUDevice, format: GPUTextureFormat) {
        this.device = device;
        this.uniform = device.createBuffer({
            size: this.data.byteLength,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather particles uniform",
        });
        this.regionBuffer = device.createBuffer({
            size: this.regionData.byteLength,
            usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather precipitation regions",
        });
        this.emitterBuffer = device.createBuffer({
            size: this.roots.byteLength,
            usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather precipitation emitters",
        });
        this.distantBuffer = device.createBuffer({
            size: this.distant.roots.byteLength,
            usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather distant snow emitters",
        });
        this.boltBuffer = device.createBuffer({
            size: this.boltVertices.byteLength,
            usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather lightning segments",
        });
        this.trailBuffer = device.createBuffer({
            size: this.trails.segments.byteLength,
            usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather wind trails",
        });
        this.ambientBuffer = device.createBuffer({
            size: this.ambient.motes.byteLength,
            usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather ambient motes",
        });
        const groupLayout = device.createBindGroupLayout({ entries: [{
            binding: 0,
            visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
            buffer: { type: "uniform" },
        }, {
            binding: 1,
            visibility: GPU_SHADER_STAGE.VERTEX,
            buffer: { type: "read-only-storage" },
        }] });
        this.group = device.createBindGroup({
            layout: groupLayout,
            entries: [{ binding: 0, resource: { buffer: this.uniform } },
                { binding: 1, resource: { buffer: this.regionBuffer } }],
        });
        const layout = device.createPipelineLayout({ bindGroupLayouts: [groupLayout] });
        const module = device.createShaderModule({ code: WEATHER_PARTICLES_WGSL, label: "Real Weather particles" });
        const start: GPUVertexAttribute = { shaderLocation: 0, offset: 0, format: "float32x4" };
        const end: GPUVertexAttribute = { shaderLocation: 1, offset: 16, format: "float32x4" };
        const pipeline = (label: string, entry: string, stride: number, attributes: GPUVertexAttribute[]) => device.createRenderPipeline({
            label,
            layout,
            vertex: { module, entryPoint: `vs_${entry}`, buffers: [{
                arrayStride: stride * 4,
                stepMode: "instance",
                attributes,
            }] },
            fragment: { module, entryPoint: `fs_${entry}`, targets: [{
                format,
                blend: {
                    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
                    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
                },
            }] },
            primitive: { topology: "triangle-list" },
            depthStencil: { format: SCENE_DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "less-equal" },
        });
        this.particles = pipeline("Real Weather precipitation", "weather", EMITTER_STRIDE, [start]);
        this.bolts = pipeline("Real Weather lightning", "bolt", BOLT_STRIDE, [start, end]);
    }

    encode(renderer: WebGPURenderer, encoder: GPUCommandEncoder, frame: WeatherFrameTargets,
        weather: AtmosphereFrame, options: WeatherOptions): void {
        const rain = weather.rain >= 0.01;
        const snow = weather.snow >= 0.01;
        const dust = weather.dust >= 0.01;
        const hail = weather.hail ?? 0;
        const hurricane = weather.hurricane ?? 0;
        const bolt = weather.lightningAge >= 0 && weather.lightningGlow >= 0.015;
        const wind = windTrailsActive(weather, options);
        const ambient = ambientMotesActive(weather, options);
        const localParticles = rain || snow || dust || hail >= 0.01;
        if (weather.lightningAge < 0) this.boltSeed = undefined;
        if ((!localParticles && !bolt && !wind && !ambient) || frame.clip.width <= 0 || frame.clip.height <= 0) return;

        const regional = options.regionalLogic !== false;
        const regionalTypes = regional ? (snow ? SNOW_PARTICLE_BIT : 0) | (dust ? DUST_PARTICLE_BIT : 0) |
            (hail >= 0.01 ? HAIL_PARTICLE_BIT : 0) : 0;
        if (localParticles) this.updateEmitters(renderer, emitterDensity(options.quality), regionalTypes);
        if (bolt && weather.lightningSeed !== this.boltSeed) this.buildBolt(renderer, weather);
        const [playerX, playerZ] = renderer.playerPosUni;
        const drawDistance = snow ? resolveWebGPURenderDistance(renderer) : 0;
        const storm = blowingSnow(weather);
        if (snow) {
            this.snowClock.update(frame.now, storm);
            this.updateDistantSnow(renderer, playerX, playerZ, drawDistance, options.quality, regional);
        }
        const drawParticles = localParticles && this.emitterCount > 0;
        const drawDistant = snow && this.distant.count > 0;
        if (wind) this.trails.update(renderer, playerX, playerZ, renderer.getPlayerRawPlane(), weather, options, frame.now);
        if (ambient) this.ambient.update(renderer, playerX, playerZ, renderer.getPlayerRawPlane(), weather, options, frame.now);
        const drawTrails = wind && this.trails.count > 0;
        const drawAmbient = ambient && this.ambient.count > 0;
        if (!drawParticles && !drawDistant && !bolt && !drawTrails && !drawAmbient) return;
        if (drawTrails) {
            this.device.queue.writeBuffer(this.trailBuffer, 0, this.trails.segments.buffer, 0,
                this.trails.count * WIND_TRAIL_STRIDE * 4);
        }
        if (drawAmbient) {
            this.device.queue.writeBuffer(this.ambientBuffer, 0, this.ambient.motes.buffer, 0,
                this.ambient.count * AMBIENT_MOTE_STRIDE * 4);
        }

        const camera = renderer.osrsClient.camera;
        const world = camera.cameraMatrix;
        const light = weather.environment;
        const halfWidth = frame.width / 2;
        const halfHeight = frame.height / 2;
        this.data.set(camera.viewProjMatrix, 0);
        this.data.set([world[0], world[1], world[2], 0], 16);
        this.data.set([frame.now / 1000, weather.rain, weather.snow, weather.flash], 20);
        for (let color = 0; color < 3; color++) {
            this.data[24 + color] = light.ambientColor[color] * light.ambient * 0.40 +
                light.directionalColor[color] * light.lightStrength * 0.15;
        }
        this.data[27] = Number(frame.linearColor);
        this.data.set([...weather.windDirection, weather.wind, weather.gust], 28);
        this.data.set([halfWidth, halfHeight, Math.abs(camera.projectionMatrix[0]) * halfWidth,
            Math.max(0.65, frame.height / 900)], 32);
        this.data.set([world[12], world[13], world[14], weather.lightningGlow], 36);
        this.data.set([storm, weather.dust, playerX, playerZ], 40);
        this.data.set([drawDistance, rainParticleDensity(weather.rain), this.snowClock.time, this.snowClock.stormTime], 44);
        this.data[48] = hail;
        this.data[49] = hurricane;
        this.data[52] = this.regionStartX;
        this.data[53] = this.regionStartZ;
        this.data[54] = SHELTER_SPAN;
        this.data[55] = this.regionChecks;
        this.device.queue.writeBuffer(this.uniform, 0, this.data);

        const pass = encoder.beginRenderPass({
            label: "Real Weather particles",
            colorAttachments: [{ view: frame.colorView, loadOp: "load", storeOp: "store" }],
            depthStencilAttachment: { view: frame.depthView, depthReadOnly: true },
        });
        pass.setScissorRect(frame.clip.x, frame.clip.y, frame.clip.width, frame.clip.height);
        pass.setBindGroup(0, this.group);
        if (bolt || drawTrails) {
            pass.setPipeline(this.bolts);
            if (drawTrails) {
                pass.setVertexBuffer(0, this.trailBuffer);
                pass.draw(6, this.trails.count);
            }
            if (bolt) {
                pass.setVertexBuffer(0, this.boltBuffer);
                pass.draw(6, this.boltCount);
            }
        }
        if (drawParticles) {
            pass.setPipeline(this.particles);
            pass.setVertexBuffer(0, this.emitterBuffer);
            if (rain) pass.draw(12, this.emitterCount);
            if (rain && hurricane >= 0.01) pass.draw(12, this.emitterCount, 36);
            if (snow) pass.draw(6, this.emitterCount, 12);
            if (dust) pass.draw(6, this.emitterCount, 18);
            if (hail >= 0.01) pass.draw(6, this.emitterCount, 30);
        }
        if (drawDistant) {
            pass.setPipeline(this.particles);
            pass.setVertexBuffer(0, this.distantBuffer);
            pass.draw(6, this.distant.count, 24);
        }
        if (drawAmbient) {
            pass.setPipeline(this.particles);
            pass.setVertexBuffer(0, this.ambientBuffer);
            for (let kind = 0, first = 0; kind < this.ambient.counts.length; kind++) {
                const count = this.ambient.counts[kind];
                if (count) pass.draw(6, count, AMBIENT_MOTE_DRAW_VERTEX + 6 * kind, first);
                first += count;
            }
        }
        pass.end();
    }

    private updateEmitters(renderer: WebGPURenderer, density: number, regionalTypes: number): void {
        const [x, z] = renderer.playerPosUni;
        const plane = renderer.getPlayerRawPlane();
        const cellX = Math.floor(x / 4);
        const cellZ = Math.floor(z / 4);
        const startX = cellX * 4 + 2 - EMITTER_RADIUS - SHELTER_BORDER;
        const startZ = cellZ * 4 + 2 - EMITTER_RADIUS - SHELTER_BORDER;
        const instance = regionalTypes && renderer.instanceActive ? renderer : undefined;
        const templateChunks = instance?.instanceTemplateChunks;
        const key = `${cellX}:${cellZ}:${plane}:${density}:${regionalTypes}:${instance?.instanceRegionX}:${instance?.instanceRegionY}`;
        const mapManager = renderer.mapManager;
        const activeMaps = mapManager.visibleMaps.filter(map => {
            const baseX = map.getRenderBaseTileX();
            const baseZ = map.getRenderBaseTileY();
            const span = map.getLocalTileSpan();
            return baseX < startX + SHELTER_SPAN && baseX + span > startX &&
                baseZ < startZ + SHELTER_SPAN && baseZ + span > startZ &&
                map.canRender(renderer.stats.frameCount) &&
                !mapManager.worldEntityMapIds.has(getMapSquareId(map.mapX, map.mapY));
        });
        if (key === this.emitterKey && templateChunks === this.templateChunks && activeMaps.length === this.maps.length &&
            activeMaps.every((map, index) => map === this.maps[index])) return;

        this.emitterKey = key;
        this.templateChunks = templateChunks;
        this.maps = activeMaps;
        this.emitterCount = 0;
        this.regionChecks = 0;
        this.regionStartX = startX;
        this.regionStartZ = startZ;
        if (regionalTypes) this.regionData.fill(0);
        this.shelter.fill(1);
        const terrain: ({ map: WebGPUMapSquare; plane: number } | undefined)[] = new Array(this.shelter.length);
        for (const map of activeMaps) {
            const baseX = map.getRenderBaseTileX();
            const baseZ = map.getRenderBaseTileY();
            const span = map.getLocalTileSpan();
            for (let row = Math.max(0, baseZ - startZ); row < Math.min(SHELTER_SPAN, baseZ + span - startZ); row++) {
                for (let column = Math.max(0, baseX - startX); column < Math.min(SHELTER_SPAN, baseX + span - startX); column++) {
                    const lx = startX + column - baseX;
                    const lz = startZ + row - baseZ;
                    const heightPlane = resolveHeightSamplePlaneForLocal(map, plane, lx, lz);
                    if (isRoofedTile(map, lx, lz, heightPlane)) continue;
                    const index = row * SHELTER_SPAN + column;
                    this.shelter[index] = 0;
                    terrain[index] = { map, plane: heightPlane };
                    if (regionalTypes) {
                        const climate = particleClimateAt(renderer, startX + column, startZ + row, plane);
                        let allowed = regionalTypes;
                        if ((regionalTypes & SNOW_PARTICLE_BIT) && !regionAllowsWeather(climate, "Snow")) allowed &= ~SNOW_PARTICLE_BIT;
                        if ((regionalTypes & DUST_PARTICLE_BIT) && !regionAllowsWeather(climate, "Sandstorm")) allowed &= ~DUST_PARTICLE_BIT;
                        if ((regionalTypes & HAIL_PARTICLE_BIT) && !regionAllowsWeather(climate, "Hail")) allowed &= ~HAIL_PARTICLE_BIT;
                        this.regionData[index] = allowed;
                        this.regionChecks |= regionalTypes & ~allowed;
                    }
                }
            }
        }
        for (let row = SHELTER_BORDER; row < SHELTER_SPAN - SHELTER_BORDER; row++) {
            for (let column = SHELTER_BORDER; column < SHELTER_SPAN - SHELTER_BORDER; column++) {
                const surface = terrain[row * SHELTER_SPAN + column];
                if (!surface) continue;
                const tileX = startX + column;
                const tileZ = startZ + row;
                for (let emitter = 0; emitter < density; emitter++) {
                    const hash = weatherHash(tileX * 31 + emitter, tileZ);
                    const offsetX = (hash & 255) / 256;
                    const offsetZ = (hash >>> 8 & 255) / 256;
                    if (this.overlapsShelter(column + offsetX, row + offsetZ)) continue;
                    const x = tileX + offsetX;
                    const z = tileZ + offsetZ;
                    const height = surface.map.sampleHeightAtExactPlane(x, z, surface.plane) - 0.055;
                    this.roots.set([x, height, z, (hash >>> 16) / 65536],
                        this.emitterCount++ * EMITTER_STRIDE);
                }
            }
        }
        if (this.emitterCount) {
            this.device.queue.writeBuffer(this.emitterBuffer, 0, this.roots.buffer, 0,
                this.emitterCount * EMITTER_STRIDE * 4);
        }
        if (this.regionChecks) this.device.queue.writeBuffer(this.regionBuffer, 0, this.regionData);
    }

    private updateDistantSnow(renderer: WebGPURenderer, x: number, z: number, distance: number,
        quality: WeatherOptions["quality"], regional: boolean): void {
        const mapManager = renderer.mapManager;
        const frameCount = renderer.stats.frameCount;
        this.distant.trackMaps(mapManager);
        const changed = this.distant.update(x, z, renderer.getPlayerRawPlane(), distance, quality,
            `${mapManager.getGridRevision()}:${mapManager.mapSquares.size}:${mapManager.visibleMapCount}`,
            (worldX, worldZ, plane) => {
                const tileX = Math.floor(worldX);
                const tileZ = Math.floor(worldZ);
                const map = mapManager.getMapForWorldTile(tileX, tileZ);
                if (!map?.canRender(frameCount)) return;
                const localX = tileX - map.getRenderBaseTileX();
                const localZ = tileZ - map.getRenderBaseTileY();
                const heightPlane = resolveHeightSamplePlaneForLocal(map, plane, localX, localZ);
                if (isRoofedTile(map, localX, localZ, heightPlane)) return;
                return map.sampleHeightAtExactPlane(worldX, worldZ, heightPlane);
            }, regional ? renderer : undefined,
        );
        if (changed && this.distant.count) {
            this.device.queue.writeBuffer(this.distantBuffer, 0, this.distant.roots.buffer, 0,
                this.distant.count * DISTANT_SNOW_STRIDE * 4);
        }
    }

    /** Reserve the largest possible wind sweep so gusts cannot carry drops through a hidden roof. */
    private overlapsShelter(x: number, z: number): boolean {
        const radius = PRECIPITATION_FOOTPRINT_RADIUS;
        for (let row = Math.floor(z - radius); row <= Math.floor(z + radius); row++) {
            for (let column = Math.floor(x - radius); column <= Math.floor(x + radius); column++) {
                if (!this.shelter[row * SHELTER_SPAN + column]) continue;
                const dx = Math.max(column - x, x - column - 1, 0);
                const dz = Math.max(row - z, z - row - 1, 0);
                if (dx * dx + dz * dz <= radius * radius) return true;
            }
        }
        return false;
    }

    private buildBolt(renderer: WebGPURenderer, weather: AtmosphereFrame): void {
        const seed = weather.lightningSeed;
        this.boltSeed = seed;
        this.boltCount = 0;
        const random = (index: number) => weatherHash(seed, index) / 0x100000000;
        const [stormX, , stormZ] = weather.lightningDirection;
        const [x, z] = renderer.playerPosUni;
        // The atmospheric flash and the bolt share the direction chosen when the strike starts.
        const travel = Math.hypot(stormX, stormZ);
        if (travel < 0.001) return;
        const directionX = stormX / travel;
        const directionZ = stormZ / travel;
        const distance = 38 + random(1) * 30;
        const strikeX = x + directionX * distance;
        const strikeZ = z + directionZ * distance;
        const plane = renderer.getPlayerRawPlane();
        const groundMap = renderer.mapManager.getMapForWorldTile(Math.floor(strikeX), Math.floor(strikeZ));
        const groundY = groundMap ? groundMap.sampleHeightAtExactPlane(strikeX, strikeZ, plane)
            : renderer.sampleHeightAtExactPlane(x, z, plane);
        const height = 48 + random(2) * 22;
        const lean = (random(3) - 0.5) * 10;
        const point = (along: number, sideways: number, depth: number): Point => {
            return [strikeX + directionZ * sideways + directionX * depth, groundY - height * (1 - along) - 0.04,
                strikeZ - directionX * sideways + directionZ * depth];
        };
        let start = point(0, lean, 4);
        for (let step = 1; step <= BOLT_STEPS; step++) {
            const along = step / BOLT_STEPS;
            const sway = (random(step + 4) - 0.5) * (along < 0.85 ? 8 : 3) + lean * (1 - along);
            const end = step === BOLT_STEPS ? point(1, 0, 0) : point(along, sway, (random(step + 23) - 0.5) * 5);
            this.addBoltSegment(start, end, 1 - along * 0.26, 9.6 - along * 3.15);
            if (BOLT_FORKS.includes(step)) {
                let branch = end;
                const side = random(step + 47) < 0.5 ? -1 : 1;
                for (let fork = 1; fork <= FORK_STEPS; fork++) {
                    const next = point(along + fork * 0.047, sway + side * fork * 2.1 + (random(step * 8 + fork) - 0.5) * 2.4, fork);
                    this.addBoltSegment(branch, next, 0.78 - fork * 0.15, 3.0 - fork * 0.38);
                    branch = next;
                }
            }
            start = end;
        }
        this.device.queue.writeBuffer(this.boltBuffer, 0, this.boltVertices);
    }

    private addBoltSegment(start: Point, end: Point, intensity: number, width: number): void {
        this.boltVertices.set([...start, intensity, ...end, width], this.boltCount++ * BOLT_STRIDE);
    }

    dispose(): void {
        this.distant.dispose();
        this.uniform.destroy();
        this.regionBuffer.destroy();
        this.emitterBuffer.destroy();
        this.distantBuffer.destroy();
        this.boltBuffer.destroy();
        this.trailBuffer.destroy();
        this.ambientBuffer.destroy();
    }
}
