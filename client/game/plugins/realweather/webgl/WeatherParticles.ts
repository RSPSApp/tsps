import { PicoGL, type DrawCall, type Program, type VertexArray, type VertexBuffer } from "picogl";

import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import { resolveHeightSamplePlaneForLocal } from "../../../scene/PlaneResolver";
import {
    AMBIENT_MOTE_SEED_STEPS, AMBIENT_MOTE_SHAPE, AMBIENT_MOTE_STRIDE, MAX_AMBIENT_MOTES, WeatherAmbientMotes,
} from "../WeatherAmbientMotes";
import { isRoofedTile, weatherHash, type AtmosphereFrame } from "../WeatherAtmosphere";
import { regionAllowsWeather } from "../WeatherClimate";
import type { WeatherOptions } from "../WeatherConfig";
import {
    blowingSnow, DISTANT_SNOW_CALM_DRIFT, DISTANT_SNOW_STORM_DRIFT, DISTANT_SNOW_STRIDE, DISTANT_SNOW_WIND_DRIFT,
    DistantSnowField, HAIL_BOUNCE_HEIGHT, HAIL_BOUNCE_SECONDS, HAIL_KICK_DISTANCE, LOCAL_PRECIPITATION_RADIUS,
    MAX_DISTANT_SNOW_ROOTS, MAX_PARTICLE_WIND, particleClimateAt, precipitationBudget, SnowFallClock, wrapSnowCoordinate,
} from "../WeatherParticleField";
import { MAX_WIND_SEGMENTS, WeatherWindTrails, WIND_TRAIL_STRIDE } from "../WeatherWindTrails";

const RADIUS = LOCAL_PRECIPITATION_RADIUS;
const FALL_HEIGHT = 9;
const SPLASH_SECONDS = 0.23;
const MAX_PARTICLES = 2060;
const BOLT_STEPS = 12;
const FORK_STEPS = 3;
const MAX_SEGMENTS = BOLT_STEPS + FORK_STEPS;
const FLOATS_PER_ATTRIBUTE = 4;
const MAX_INSTANCES = MAX_PARTICLES + MAX_DISTANT_SNOW_ROOTS + MAX_SEGMENTS + MAX_WIND_SEGMENTS + MAX_AMBIENT_MOTES;

type Point = readonly [number, number, number];
type BoltSegment = { start: Point; end: Point; width: number };

type ParticleKind = "rain" | "snow" | "dust" | "hail";

function snowFallHeight(seed: number): number {
    return 5.8 + (seed * 13.71 % 1) * 5.6;
}

interface Particle {
    x: number;
    y: number;
    z: number;
    ground: number;
    tileX: number;
    tileZ: number;
    velocity: number;
    opacity: number;
    kind: ParticleKind;
    seed: number;
    age: number;
    lifetime: number;
    splashAge: number;
}

/** Camera-local weather in world units. Scene depth occludes the quads like other scenery. */
export class WeatherParticles {
    private readonly positions = new Float32Array(MAX_INSTANCES * FLOATS_PER_ATTRIBUTE);
    private readonly motion = new Float32Array(MAX_INSTANCES * FLOATS_PER_ATTRIBUTE);
    private readonly positionBuffer: VertexBuffer;
    private readonly motionBuffer: VertexBuffer;
    private readonly corners: VertexBuffer;
    private readonly array: VertexArray;
    private readonly drawCall: DrawCall;
    private readonly particles: (Particle | undefined)[] = [];
    private readonly bolt: BoltSegment[] = [];
    private readonly distant = new DistantSnowField();
    private readonly snowClock = new SnowFallClock();
    private readonly trails = new WeatherWindTrails();
    private readonly ambient = new WeatherAmbientMotes();
    private boltSeed?: number;
    private readonly light = new Float32Array(3);
    private readonly targetSize = new Float32Array(2);
    private readonly cameraRight = new Float32Array(3);
    private last = -Infinity;
    private lastX = NaN;
    private lastZ = NaN;
    private lastPlane = -1;
    private regional = true;
    private instanceChunks?: WebGLOsrsRenderer["instanceTemplateChunks"];

    constructor(private readonly renderer: WebGLOsrsRenderer, program: Program) {
        const { app } = renderer;
        this.positionBuffer = app.createVertexBuffer(PicoGL.FLOAT, 4, this.positions, PicoGL.DYNAMIC_DRAW);
        this.motionBuffer = app.createVertexBuffer(PicoGL.FLOAT, 4, this.motion, PicoGL.DYNAMIC_DRAW);
        this.corners = app.createVertexBuffer(PicoGL.FLOAT, 2, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
        this.array = app.createVertexArray()
            .vertexAttributeBuffer(2, this.corners)
            .instanceAttributeBuffer(0, this.positionBuffer)
            .instanceAttributeBuffer(1, this.motionBuffer);
        this.drawCall = app.createDrawCall(program, this.array).primitive(PicoGL.TRIANGLE_STRIP);
        this.distant.trackMaps(renderer.mapManager);
    }

    draw(weather: AtmosphereFrame, options: WeatherOptions, now: number): void {
        const { renderer } = this;
        const dt = Math.min(0.12, Math.max(0, (now - this.last) / 1000));
        const [playerX, playerZ] = renderer.playerPosUni;
        const plane = renderer.getPlayerRawPlane();
        const regional = options.regionalLogic !== false;
        const instanceChunks = regional && renderer.instanceActive ? renderer.instanceTemplateChunks : undefined;
        const reset = now - this.last > 500 || plane !== this.lastPlane
            || regional !== this.regional || instanceChunks !== this.instanceChunks
            || Math.hypot(playerX - this.lastX, playerZ - this.lastZ) > RADIUS * 0.5;
        if (reset) this.reset();
        this.regional = regional;
        this.instanceChunks = instanceChunks;
        this.last = now;
        this.lastX = playerX;
        this.lastZ = playerZ;
        this.lastPlane = plane;
        const budget = precipitationBudget(weather, options.quality);
        const snowEnd = budget.rain + budget.snow;
        const dustEnd = snowEnd + budget.dust;
        const count = Math.min(MAX_PARTICLES, dustEnd + budget.hail);
        if (this.particles.length > count) this.particles.length = count;
        const blizzard = blowingSnow(weather);
        const hailOpacity = Math.min(1, (weather.hail ?? 0) / 0.14);
        const windX = weather.windDirection[0] * weather.windSpeed;
        const windZ = weather.windDirection[1] * weather.windSpeed;
        let size = 0;
        for (let i = 0; i < count; i++) {
            const kind = i < budget.rain ? "rain" : i < snowEnd ? "snow" : i < dustEnd ? "dust" : "hail";
            const impactSeconds = kind === "hail" ? HAIL_BOUNCE_SECONDS : SPLASH_SECONDS;
            let particle = this.particles[i];
            if (!particle || particle.kind !== kind || particle.splashAge >= impactSeconds
                || particle.age >= particle.lifetime
                || (kind !== "snow" && Math.hypot(particle.x - playerX, particle.z - playerZ) > RADIUS)) {
                particle = this.particles[i] = this.spawn(playerX, playerZ, plane, kind, reset || particle?.kind !== kind);
                if (!particle) continue;
            }

            particle.age += dt;
            const windResponse = kind === "dust" ? 0.44 + particle.seed * 0.24 :
                kind === "snow" ? 0.11 + blizzard * (0.14 + particle.seed * 0.19) :
                kind === "hail" ? 0.22 : 0.17;
            const flutter = kind === "snow" ? Math.sin(particle.seed * 39 + now * (0.0019 + particle.seed * 0.0022)) * (0.32 + blizzard * 0.62) : 0;
            const velocityX = windX * windResponse + flutter * weather.windDirection[1];
            const velocityZ = windZ * windResponse - flutter * weather.windDirection[0];
            if (particle.splashAge < 0) {
                particle.x += velocityX * dt;
                particle.z += velocityZ * dt;
                particle.y += particle.velocity * dt;
                const oldX = particle.x;
                const oldZ = particle.z;
                if (kind === "snow") {
                    particle.x = wrapSnowCoordinate(oldX, playerX);
                    particle.z = wrapSnowCoordinate(oldZ, playerZ);
                }
                const tileX = Math.floor(particle.x);
                const tileZ = Math.floor(particle.z);
                if (tileX !== particle.tileX || tileZ !== particle.tileZ || particle.y >= particle.ground - 0.12) {
                    const ground = this.particleGround(particle.x, particle.z, plane, kind);
                    if (ground === undefined) {
                        this.particles[i] = undefined;
                        continue;
                    }
                    if (kind === "dust" || particle.x !== oldX || particle.z !== oldZ) particle.y += ground - particle.ground;
                    particle.ground = ground;
                    particle.tileX = tileX;
                    particle.tileZ = tileZ;
                }
                if (particle.y >= particle.ground) {
                    if (kind === "snow") {
                        particle.y = particle.ground - snowFallHeight(particle.seed);
                        particle.age = 0;
                    } else if (kind === "dust") {
                        this.particles[i] = undefined;
                        continue;
                    } else {
                        particle.y = particle.ground - 0.055;
                        particle.splashAge = 0;
                    }
                }
            } else {
                const elapsed = Math.min(dt, impactSeconds - particle.splashAge);
                particle.splashAge += elapsed;
                if (kind === "hail" && !this.bounceHail(particle, plane, elapsed)) {
                    this.particles[i] = undefined;
                    continue;
                }
            }

            const distance = Math.hypot(particle.x - playerX, particle.z - playerZ) / RADIUS;
            const edgeFade = Math.min(1, Math.max(0, (1 - distance) * 3));
            const life = particle.splashAge / impactSeconds;
            const fade = kind === "dust"
                ? Math.min(1, particle.age * 8, Math.max(0, (particle.lifetime - particle.age) * 3))
                : kind === "snow" ? Math.min(1, particle.age * 4, (particle.ground - particle.y) * 2.8)
                : life < 0 ? 1 : Math.max(0, 1 - life) ** 0.65;
            if (edgeFade <= 0) continue;
            const index = size * FLOATS_PER_ATTRIBUTE;
            this.positions[index] = particle.x;
            this.positions[index + 1] = particle.y;
            this.positions[index + 2] = particle.z;
            this.positions[index + 3] = particle.opacity * edgeFade * fade * (kind === "hail" ? hailOpacity : 1);
            this.motion[index] = velocityX;
            this.motion[index + 1] = particle.velocity;
            this.motion[index + 2] = velocityZ;
            this.motion[index + 3] = kind === "dust" ? -1 : kind === "snow" ? 1 + particle.seed * 0.50 :
                kind === "hail" ? 3.1 + particle.seed * 0.8 : life < 0 ? 0 : 2 + Math.min(1, life);
            size++;
        }
        if (weather.snow >= 0.01) size = this.appendDistantSnow(size, weather, options, now, playerX, playerZ, plane, blizzard);
        this.trails.update(renderer, playerX, playerZ, plane, weather, options, now);
        const { segments, count: trailCount } = this.trails;
        for (let i = 0; i < trailCount; i++) {
            const start = i * WIND_TRAIL_STRIDE;
            const index = size++ * FLOATS_PER_ATTRIBUTE;
            for (let component = 0; component < FLOATS_PER_ATTRIBUTE; component++) {
                this.positions[index + component] = segments[start + component];
                this.motion[index + component] = segments[start + FLOATS_PER_ATTRIBUTE + component];
            }
        }
        this.ambient.update(renderer, playerX, playerZ, plane, weather, options, now);
        const { counts, motes } = this.ambient;
        for (let kind = 0, mote = 0; kind < counts.length; kind++) {
            for (let i = 0; i < counts[kind]; i++, mote++) {
                const at = mote * AMBIENT_MOTE_STRIDE;
                const index = size++ * FLOATS_PER_ATTRIBUTE;
                const packed = motes[at + 3];
                const variant = Math.floor(packed);
                this.positions[index] = motes[at];
                this.positions[index + 1] = motes[at + 1];
                this.positions[index + 2] = motes[at + 2];
                this.positions[index + 3] = packed - variant;
                this.motion[index + 3] = AMBIENT_MOTE_SHAPE - kind - variant / AMBIENT_MOTE_SEED_STEPS;
            }
        }
        if (weather.lightningGlow > 0.018) {
            if (this.boltSeed !== weather.lightningSeed) this.buildBolt(weather, playerX, playerZ, plane);
            for (const segment of this.bolt) {
                const index = size * FLOATS_PER_ATTRIBUTE;
                this.positions.set(segment.start, index);
                this.positions[index + 3] = Math.min(1, weather.lightningGlow * 1.5);
                this.motion.set(segment.end, index);
                this.motion[index + 3] = 4 + segment.width;
                size++;
            }
        }
        if (size === 0) return;

        const end = size * FLOATS_PER_ATTRIBUTE;
        this.positionBuffer.data(this.positions.subarray(0, end));
        this.motionBuffer.data(this.motion.subarray(0, end));
        for (let i = 0; i < 3; i++) {
            this.light[i] = weather.lightTint[i] * Math.sqrt(weather.brightness);
        }
        this.targetSize[0] = renderer.sceneRenderWidth;
        this.targetSize[1] = renderer.sceneRenderHeight;
        const camera = renderer.osrsClient.camera;
        const world = camera.cameraMatrix;
        this.cameraRight.set([world[0], world[1], world[2]]);
        this.drawCall.uniform("u_viewProjection", camera.viewProjMatrix)
            .uniform("u_targetSize", this.targetSize)
            .uniform("u_cameraRight", this.cameraRight)
            .uniform("u_light", this.light)
            .uniform("u_blowingSnow", blizzard)
            .drawRanges([0, 4, size])
            .draw();
    }

    reset(): void {
        this.particles.length = 0;
        this.distant.reset();
        this.snowClock.reset();
        this.bolt.length = 0;
        this.boltSeed = undefined;
        this.last = -Infinity;
    }

    dispose(): void {
        this.distant.dispose();
        this.array.delete();
        this.positionBuffer.delete();
        this.motionBuffer.delete();
        this.corners.delete();
        this.reset();
    }

    private bounceHail(particle: Particle, plane: number, elapsed: number): boolean {
        const heading = particle.seed * Math.PI * 2;
        const distance = HAIL_KICK_DISTANCE * elapsed / HAIL_BOUNCE_SECONDS;
        particle.x += Math.cos(heading) * distance;
        particle.z += Math.sin(heading) * distance;
        const ground = this.particleGround(particle.x, particle.z, plane, particle.kind);
        if (ground === undefined) return false;
        const age = particle.splashAge / HAIL_BOUNCE_SECONDS;
        const rise = 4 * HAIL_BOUNCE_HEIGHT * (0.75 + particle.seed * 0.5) * age * (1 - age);
        particle.y = ground - 0.055 - rise;
        return true;
    }

    private spawn(playerX: number, playerZ: number, plane: number, kind: ParticleKind, spread: boolean): Particle | undefined {
        const first = Math.random();
        const second = Math.random();
        const heading = first * Math.PI * 2;
        const distance = Math.sqrt(second) * RADIUS;
        const x = playerX + (kind === "snow" ? (first * 2 - 1) * RADIUS : Math.cos(heading) * distance);
        const z = playerZ + (kind === "snow" ? (second * 2 - 1) * RADIUS : Math.sin(heading) * distance);
        const ground = this.particleGround(x, z, plane, kind);
        if (ground === undefined) return;

        const seed = Math.random();
        const lifetime = kind === "dust" ? 0.8 + seed * 1.35 : Infinity;
        const height = kind === "dust" ? 0.4 + Math.random() * 4.5
            : kind === "snow" ? 0.1 + Math.random() * (snowFallHeight(seed) - 0.1)
            : spread ? 0.1 + Math.random() * (FALL_HEIGHT - 0.1) : FALL_HEIGHT;
        return {
            x,
            y: ground - height,
            z,
            ground,
            tileX: Math.floor(x),
            tileZ: Math.floor(z),
            velocity: kind === "snow" ? 0.83 + seed * 1.6 : kind === "dust" ? (seed - 0.5) * 0.45 :
                kind === "hail" ? 19 + seed * 10 : 13 + seed * 7,
            opacity: kind === "snow" ? 0.47 + (seed * 17.93 % 1) * 0.42 : kind === "dust" ? 0.34 + seed * 0.36 :
                kind === "hail" ? 0.68 + seed * 0.22 : 0.55 + seed * 0.27,
            kind,
            seed,
            age: kind === "snow" ? 1 : kind === "dust" && spread ? Math.random() * lifetime : 0,
            lifetime,
            splashAge: -1,
        };
    }

    private appendDistantSnow(size: number, weather: AtmosphereFrame, options: WeatherOptions, now: number,
        playerX: number, playerZ: number, plane: number, storm: number): number {
        const drawDistance = this.renderer.getFrameRenderDistanceTiles();
        const manager = this.renderer.mapManager;
        this.distant.update(playerX, playerZ, plane, drawDistance, options.quality,
            `${manager.getGridRevision()}:${manager.mapSquares.size}:${manager.visibleMapCount}`, this.surfaceHeight,
            this.regional ? this.renderer : undefined);
        const { roots, count } = this.distant;
        this.snowClock.update(now, storm);
        const { time, stormTime } = this.snowClock;
        const drift = DISTANT_SNOW_CALM_DRIFT + Math.min(MAX_PARTICLE_WIND, weather.wind) *
            (DISTANT_SNOW_WIND_DRIFT + storm * DISTANT_SNOW_STORM_DRIFT);
        const [windX, windZ] = weather.windDirection;
        const opacity = weather.snow * (0.40 + storm * 0.40);
        for (let i = 0; i < count; i++) {
            const root = i * DISTANT_SNOW_STRIDE;
            const x = roots[root], z = roots[root + 2], seed = roots[root + 3];
            const distance = Math.hypot(x - playerX, z - playerZ);
            const edge = Math.min(1, (distance - 13) / 9, (drawDistance - distance) / 8);
            if (edge <= 0) continue;
            const phase = time * (0.22 + seed * 0.08) + stormTime * 0.19 + seed;
            const t = phase - Math.floor(phase);
            const fallFade = Math.min(1, t * 9, (1 - t) * 9);
            const travel = (t - 0.5) * drift;
            const index = size++ * FLOATS_PER_ATTRIBUTE;
            this.positions[index] = x + windX * travel;
            this.positions[index + 1] = roots[root + 1] - (1 - t) * Math.min(44, 7 + distance * 0.08);
            this.positions[index + 2] = z + windZ * travel;
            this.positions[index + 3] = opacity * edge * fallFade;
            this.motion[index + 3] = 1.6 + seed * 0.35;
        }
        return size;
    }

    private buildBolt(weather: AtmosphereFrame, playerX: number, playerZ: number, plane: number): void {
        const { renderer } = this;
        const seed = this.boltSeed = weather.lightningSeed;
        this.bolt.length = 0;
        const random = (index: number) => weatherHash(seed, index) / 0x100000000;
        const [stormX, , stormZ] = weather.lightningDirection;
        const travel = Math.hypot(stormX, stormZ);
        if (travel < 0.001) return;
        const directionX = stormX / travel;
        const directionZ = stormZ / travel;
        const distance = 38 + random(1) * 30;
        const strikeX = playerX + directionX * distance;
        const strikeZ = playerZ + directionZ * distance;
        const map = renderer.mapManager.getMapForWorldTile(Math.floor(strikeX), Math.floor(strikeZ));
        const ground = map?.canRender(renderer.stats.frameCount)
            ? renderer.sampleHeightAtExactPlane(strikeX, strikeZ, plane)
            : renderer.sampleHeightAtExactPlane(playerX, playerZ, plane);
        const height = 48 + random(2) * 22;
        const point = (along: number, sway: number, depth: number): Point => [
            strikeX + directionZ * sway + directionX * depth,
            ground - height * (1 - along) - 0.04,
            strikeZ - directionX * sway + directionZ * depth,
        ];
        let start = point(0, (random(3) - 0.5) * 6, 3);
        for (let step = 1; step <= BOLT_STEPS; step++) {
            const along = step / BOLT_STEPS;
            const sway = (random(step + 4) - 0.5) * 7 * (1 - along);
            const end = step === BOLT_STEPS ? point(1, 0, 0) : point(along, sway, (random(step + 18) - 0.5) * 3);
            this.bolt.push({ start, end, width: 3.9 - along * 1.2 });
            if (step === 6) {
                let branch = end;
                const side = random(50) > 0.5 ? 1 : -1;
                for (let fork = 1; fork <= FORK_STEPS; fork++) {
                    const next = point(along + fork * 0.08, sway + side * fork * 1.8, fork * 1.1);
                    this.bolt.push({ start: branch, end: next, width: 2.2 - fork * 0.4 });
                    branch = next;
                }
            }
            start = end;
        }
    }

    private particleGround(x: number, z: number, plane: number, kind: ParticleKind): number | undefined {
        if (this.regional && kind !== "rain") {
            const preset = kind === "snow" ? "Snow" : kind === "dust" ? "Sandstorm" : "Hail";
            if (!regionAllowsWeather(particleClimateAt(this.renderer, x, z, plane), preset)) return;
        }
        return this.surfaceHeight(x, z, plane);
    }

    private readonly surfaceHeight = (x: number, z: number, plane: number): number | undefined => {
        const { renderer } = this;
        const tileX = Math.floor(x);
        const tileZ = Math.floor(z);
        const map = renderer.mapManager.getMapForWorldTile(tileX, tileZ);
        if (!map?.canRender(renderer.stats.frameCount)) return;
        const localX = tileX - map.getRenderBaseWorldX();
        const localZ = tileZ - map.getRenderBaseWorldY();
        const heightPlane = resolveHeightSamplePlaneForLocal(map, plane, localX, localZ);
        if (isRoofedTile(map, localX, localZ, heightPlane)) return;
        const ground = renderer.sampleHeightAtExactPlane(x, z, heightPlane);
        return Number.isFinite(ground) ? ground : undefined;
    };
}
