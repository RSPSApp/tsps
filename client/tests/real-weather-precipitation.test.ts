import assert from "node:assert/strict";
import { test } from "node:test";
import { CollisionFlag } from "../common/CollisionFlag";
import { AMBIENT_MOTE_DRAW_VERTEX, MAX_AMBIENT_MOTES } from "../game/plugins/realweather/WeatherAmbientMotes";
import type { SoundEffectSystem } from "../game/audio/SoundEffectSystem";
import type { AtmosphereFrame } from "../game/plugins/realweather/WeatherAtmosphere";
import { WeatherAudio } from "../game/plugins/realweather/WeatherAudio";
import { climateAt, regionAllowsWeather } from "../game/plugins/realweather/WeatherClimate";
import type { WeatherOptions } from "../game/plugins/realweather/WeatherConfig";
import {
    DISTANT_SNOW_STRIDE, DistantSnowField, DUST_PARTICLE_BIT, HAIL_PARTICLE_BIT, precipitationBudget, SNOW_PARTICLE_BIT,
} from "../game/plugins/realweather/WeatherParticleField";
import { DUST_TRAIL_SHAPE, WeatherWindTrails, WIND_TRAIL_STRIDE } from "../game/plugins/realweather/WeatherWindTrails";
import type { WeatherFrameTargets } from "../game/plugins/realweather/webgpu/WeatherFrame";
import { WeatherPrecipitation } from "../game/plugins/realweather/webgpu/WeatherPrecipitation";
import type { WebGPURenderer } from "../render/webgpu/WebGPURenderer";

function precipitationScene(x = 96, z = 96) {
    let uniform = new Float32Array();
    let regionMask = new Uint32Array();
    let distantWrites = 0;
    let regionalWrites = 0;
    const device = {
        createBuffer: ({ label }: GPUBufferDescriptor) => ({ label, destroy() {} }),
        createBindGroupLayout() {}, createBindGroup() {}, createPipelineLayout() {}, createShaderModule() {},
        createRenderPipeline() {},
        queue: {
            writeBuffer(target: GPUBuffer, _offset: number, data: Float32Array | Uint32Array) {
                if (target.label === "Real Weather particles uniform") uniform = (data as Float32Array).slice();
                if (target.label === "Real Weather distant snow emitters") distantWrites++;
                if (target.label === "Real Weather precipitation regions") {
                    regionMask = (data as Uint32Array).slice();
                    regionalWrites++;
                }
            },
        },
    } as unknown as GPUDevice;
    let draws: { vertices: number; count: number; firstVertex: number; firstInstance: number }[] = [];
    const encoder = {
        beginRenderPass: () => ({
            setScissorRect() {}, setBindGroup() {}, setPipeline() {}, setVertexBuffer() {}, end() {},
            draw(vertices: number, count: number, firstVertex = 0, firstInstance = 0) {
                draws.push({ vertices, count, firstVertex, firstInstance });
            },
        }),
    } as unknown as GPUCommandEncoder;
    const mapX = Math.floor(x / 64);
    const mapZ = Math.floor(z / 64);
    const map = {
        mapX, mapY: mapZ, getRenderBaseTileX: () => mapX * 64, getRenderBaseTileY: () => mapZ * 64,
        getRenderBaseWorldX: () => mapX * 64, getRenderBaseWorldY: () => mapZ * 64,
        getLocalTileSpan: () => 64, canRender: () => true, sampleHeightAtExactPlane: () => -2,
        getTileRenderFlag: () => 0, getCollisionFlag: () => 0,
    };
    const mapManager = {
        mapAddedListeners: new Set<() => void>(), mapRemovedListeners: new Set<() => void>(),
        getGridRevision: () => 1, mapSquares: new Map([[1, map]]), worldEntityMapIds: new Set(),
        visibleMapCount: 1, visibleMaps: [map], getMapForWorldTile: () => mapManager.visibleMaps[0],
    };
    const renderer = {
        playerPosUni: [x, z], getPlayerRawPlane: () => 0, stats: { frameCount: 1 }, mapManager,
        sampleHeightAtExactPlane: () => -2,
        osrsClient: {
            editorRenderDistance: 52,
            camera: { cameraMatrix: new Float32Array(16), viewProjMatrix: new Float32Array(16), projectionMatrix: [1] },
        },
    } as unknown as WebGPURenderer;
    const precipitation = new WeatherPrecipitation(device, "rgba8unorm");
    const render = (now: number, weather: Partial<AtmosphereFrame> = {}, regionalLogic = true,
        windTracers = false, ambientMotes = true) => {
        draws = [];
        const frame = { now, width: 1, height: 1, clip: { x: 0, y: 0, width: 1, height: 1 } } as WeatherFrameTargets;
        const atmosphere = {
            kind: "Snow", wind: 1, windDirection: [1, 0], snow: 1, rain: 0, dust: 0, lightningAge: -1,
            environment: { ambientColor: [1, 1, 1], directionalColor: [1, 1, 1] },
            ...weather,
        } as unknown as AtmosphereFrame;
        precipitation.encode(renderer, encoder, frame, atmosphere,
            { quality: "High", regionalLogic, windTracers, ambientMotes } as WeatherOptions);
        const distantDraws = draws.filter(draw => draw.firstVertex === 24).map(draw => draw.count);
        const tileMask = (x: number, z: number) => regionMask[(z - uniform[53]) * uniform[54] + (x - uniform[52])];
        return {
            phaseTime: uniform[46], stormTime: uniform[47], hail: uniform[48], hurricane: uniform[49], checks: uniform[55],
            draws, distantDraws, distantWrites, tileMask, regionalWrites,
        };
    };
    const coverMap = () => {
        const roofed = { ...map, getTileRenderFlag: () => 4 };
        mapManager.mapSquares.set(1, roofed);
        mapManager.visibleMaps[0] = roofed;
        for (const mapAdded of mapManager.mapAddedListeners) mapAdded();
    };
    return { render, coverMap, mapManager, dispose: () => precipitation.dispose() };
}

test("snow fall advances by elapsed time at the current blizzard intensity", () => {
    const { render, dispose } = precipitationScene();
    const now = 5 * 60 * 60 * 1000;
    assert.equal(render(now).phaseTime, 0);
    assert.equal(render(now + 100).phaseTime, Math.fround(0.1));
    const blizzard = render(now + 200, { kind: "Blizzard" });
    assert.equal(blizzard.phaseTime, Math.fround(0.2));
    assert.equal(blizzard.stormTime, Math.fround(0.1));
    assert.equal(render(now + 300, { kind: "Blizzard", wind: 0.5 }).stormTime, Math.fround(0.1715));
    dispose();
});

test("thundersnow boosts snow motion less than a blizzard at the same wind strength", () => {
    const { render, dispose } = precipitationScene();
    render(0);
    const thunder = render(100, { kind: "Thundersnow" }).stormTime;
    const blizzard = render(200, { kind: "Blizzard" }).stormTime;
    assert.ok(thunder > 0 && thunder < blizzard - thunder);
    dispose();
});

test("distant snow resamples terrain when a loaded map square is replaced", () => {
    const { render, coverMap, mapManager, dispose } = precipitationScene();
    assert.ok(render(0).distantDraws[0] > 0);
    assert.equal(render(100).distantWrites, 1);
    coverMap();
    assert.deepEqual(render(200).distantDraws, []);
    dispose();
    assert.equal(mapManager.mapAddedListeners.size, 0);
    assert.equal(mapManager.mapRemovedListeners.size, 0);
});

test("hail uses its own draw with rain and inherits roof shelter", () => {
    const { render, coverMap, dispose } = precipitationScene();
    const shower = { snow: 0, rain: 0.34, hail: 0.8 };
    const mixed = render(0, shower);
    assert.equal(mixed.hail, Math.fround(shower.hail));
    assert.deepEqual(mixed.draws.map(draw => [draw.vertices, draw.firstVertex]), [[12, 0], [6, 30]]);
    assert.ok(mixed.draws.every(draw => draw.count > 0 && draw.count <= 35 ** 2 * 3));
    assert.deepEqual(render(100, { ...shower, rain: 0 }).draws.map(draw => draw.firstVertex), [30]);
    assert.deepEqual(render(200, { ...shower, hail: 0 }).draws.map(draw => draw.firstVertex), [0]);
    coverMap();
    assert.deepEqual(render(300, shower).draws, []);
    dispose();
});

test("nearby precipitation uses different climate masks on either side of the Al Kharid gate", () => {
    const { render, dispose } = precipitationScene(3270, 3227);
    const particles = { snow: 1, dust: 1, hail: 1 };
    const all = SNOW_PARTICLE_BIT | DUST_PARTICLE_BIT | HAIL_PARTICLE_BIT;
    const regional = render(0, particles);
    assert.equal(regional.checks, all);
    assert.equal(regional.tileMask(3267, 3227), SNOW_PARTICLE_BIT | HAIL_PARTICLE_BIT);
    assert.equal(regional.tileMask(3268, 3227), DUST_PARTICLE_BIT);
    assert.equal(render(100, particles).regionalWrites, 1);
    const unrestricted = render(200, particles, false);
    assert.equal(unrestricted.checks, 0);
    assert.equal(unrestricted.regionalWrites, 1);
    assert.equal(render(300, particles).regionalWrites, 2);
    dispose();
});

test("distant snow drops emitters whose maximum wind sweep crosses into the desert", () => {
    const field = new DistantSnowField();
    const roots = (regional: boolean) => {
        field.update(3252, 3227, 0, 52, "High", "terrain", () => 0, regional ? {} : undefined);
        return Array.from({ length: field.count }, (_, index) => {
            const start = index * DISTANT_SNOW_STRIDE;
            return [field.roots[start], field.roots[start + 2]];
        });
    };
    const allowsSnow = (x: number, z: number) => regionAllowsWeather(climateAt("", x, z).name, "Snow");
    const crosses = ([x, z]: number[]) => allowsSnow(x, z) && !allowsSnow(x + 4.9, z);
    const unrestricted = roots(false);
    const regional = roots(true);
    assert.ok(unrestricted.some(crosses));
    assert.ok(regional.length > 0);
    assert.ok(regional.every(([x, z]) => allowsSnow(x, z)));
    assert.ok(!regional.some(crosses));
});

test("hurricane rain adds a second emitter layer and stays within the WebGL particle budget", () => {
    const { render, dispose } = precipitationScene();
    const rain = { rain: 1, snow: 0, dust: 0 } as AtmosphereFrame;
    const hurricane = { ...rain, hurricane: 1 };
    assert.deepEqual(render(0, rain).draws.map(draw => draw.firstVertex), [0]);
    const storm = render(100, hurricane);
    assert.equal(storm.hurricane, 1);
    assert.deepEqual(storm.draws.map(draw => draw.firstVertex), [0, 36]);
    assert.equal(storm.draws[0].count, storm.draws[1].count);
    assert.ok(precipitationBudget(hurricane, "High").rain > precipitationBudget(rain, "High").rain * 1.6);
    assert.ok(precipitationBudget(hurricane, "High").rain < 2060);
    dispose();
});

test("wind-only weather uses the precipitation depth pass and honors the wind trail toggle", () => {
    const { render, coverMap, dispose } = precipitationScene();
    const gale = { snow: 0, windSpeed: 18, gust: 1, windTracers: 1 };
    assert.deepEqual(render(0, gale).draws, []);
    const draws = render(100, gale, true, true).draws;
    assert.equal(draws.length, 1);
    assert.equal(draws[0].vertices, 6);
    assert.ok(draws[0].count > 0);
    coverMap();
    assert.deepEqual(render(200, gale, true, true).draws, []);
    dispose();
});

test("wind ribbons steer around solid props and lift dust devils above the terrain", () => {
    const weather = { windSpeed: 12, windDirection: [1, 0], gust: 0.7, windTracers: 1 } as AtmosphereFrame;
    const options = { windTracers: true, regionalLogic: false, quality: "High" } as WeatherOptions;
    let obstacleX = -1, obstacleZ = -1;
    const map = {
        mapX: 0, mapY: 0, delete() {}, getTileRenderFlag: () => 0,
        canRender: () => true,
        getRenderBaseWorldX: () => 0, getRenderBaseWorldY: () => 0, getLocalTileSpan: () => 128,
        getCollisionFlag: (_plane: number, x: number, z: number) =>
            x === obstacleX && z === obstacleZ ? CollisionFlag.OBJECT : 0,
    };
    const host = { mapManager: { getMapForWorldTile: () => map }, stats: { frameCount: 1 }, sampleHeightAtExactPlane: () => 0 };
    const trailPoints = (atmosphere: AtmosphereFrame) => {
        const field = new WeatherWindTrails();
        field.update(host, 64, 64, 0, atmosphere, options, 0);
        return Array.from({ length: field.count }, (_, i) => {
            const offset = i * WIND_TRAIL_STRIDE + 4;
            return [...field.segments.subarray(offset, offset + 4)];
        });
    };
    const unobstructed = trailPoints(weather);
    const centerOfTile = ([x, , z]: number[]) => Math.hypot(x % 1 - 0.5, z % 1 - 0.5) < 0.16;
    const blockedPoint = unobstructed.find(centerOfTile);
    assert.ok(blockedPoint);
    obstacleX = Math.floor(blockedPoint[0]);
    obstacleZ = Math.floor(blockedPoint[2]);
    const originalPoints = new Set(unobstructed.map(([x, , z]) => `${x}:${z}`));
    const deflected = trailPoints(weather);
    assert.ok(deflected.some(([x, , z]) => !originalPoints.has(`${x}:${z}`)));
    assert.ok(deflected.every(point => !centerOfTile(point) ||
        Math.floor(point[0]) !== obstacleX || Math.floor(point[2]) !== obstacleZ));

    const vortices = trailPoints({ ...weather, windTracers: 0, dustDevils: 1 });
    assert.ok(vortices.length > 0 && vortices.every(point => point[3] < DUST_TRAIL_SHAPE));
    assert.ok(vortices.some(([, height]) => height < -3));
});

test("ambient motes use separate styles in one depth pass and respect roofs and the toggle", () => {
    const { render, coverMap, dispose } = precipitationScene();
    const weather = { snow: 0, pollen: 1, diamondDust: 1, feyLights: 1 };
    assert.deepEqual(render(0, weather, false, false, false).draws, []);
    const draws = render(100, weather, false).draws;
    assert.deepEqual(draws.map(draw => draw.firstVertex), [
        AMBIENT_MOTE_DRAW_VERTEX, AMBIENT_MOTE_DRAW_VERTEX + 6, AMBIENT_MOTE_DRAW_VERTEX + 12,
    ]);
    assert.ok(draws.every(draw => draw.vertices === 6 && draw.count > 0));
    assert.ok(draws.reduce((count, draw) => count + draw.count, 0) <= MAX_AMBIENT_MOTES);
    assert.deepEqual(draws.map(draw => draw.firstInstance), [0, draws[0].count, draws[0].count + draws[1].count]);
    coverMap();
    assert.deepEqual(render(200, weather, false).draws, []);
    dispose();
});

test("motes obey climate constraints even if the frame still requests the previous preset", () => {
    const { render, dispose } = precipitationScene(3328, 3220);
    const weather = { snow: 0, pollen: 1, diamondDust: 1, feyLights: 1 };
    assert.ok(render(0, weather, false).draws.length > 0);
    assert.deepEqual(render(100, weather).draws, []);
    dispose();
});

test("fey lights in Musa Point and diamond dust in Rellekka render with regional logic on", () => {
    const karamja = precipitationScene(2918, 3176);
    const fremennik = precipitationScene(2662, 3658);
    assert.deepEqual(karamja.render(0, { snow: 0, feyLights: 1 }).draws.map(draw => draw.firstVertex),
        [AMBIENT_MOTE_DRAW_VERTEX + 12]);
    assert.deepEqual(fremennik.render(0, { snow: 0, diamondDust: 1 }).draws.map(draw => draw.firstVertex),
        [AMBIENT_MOTE_DRAW_VERTEX + 6]);
    karamja.dispose();
    fremennik.dispose();
});

test("local hail scales with intensity and quality while preserving the rain budget", () => {
    const rain = { rain: 0.34, snow: 0, dust: 0 } as AtmosphereFrame;
    const shower = { ...rain, hail: 0.8 };
    const high = precipitationBudget(shower, "High");
    assert.ok(high.hail > high.rain);
    assert.ok(high.hail < 1300);
    assert.ok(precipitationBudget(shower, "Low").hail < high.hail);
    assert.ok(precipitationBudget({ ...shower, hail: 0.4 }, "High").hail < high.hail);
    assert.equal(high.rain, precipitationBudget(rain, "High").rain);
    assert.equal(precipitationBudget(rain, "High").hail, 0);
});

const weather = (seed?: number) => ({
    surface: true, outdoor: true, kind: "Storm", windSpeed: 6, gust: 0.2,
    rain: 0, snow: 0, dust: 0, lightningAge: seed === undefined ? -1 : 0.13, lightningSeed: seed ?? 0,
}) as AtmosphereFrame;

function audioOutput() {
    const sources: { disconnected: boolean }[] = [];
    const parameter = () => ({
        setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    });
    const node = () => ({
        disconnected: false,
        connect(destination: unknown) { return destination; },
        disconnect() { this.disconnected = true; },
    });
    const context = {
        state: "running",
        sampleRate: 128,
        currentTime: 0,
        createBuffer(_channels: number, length: number) { return { getChannelData: () => new Float32Array(length) }; },
        createBufferSource() {
            const source = { ...node(), playbackRate: parameter(), start() {}, stop() {} };
            sources.push(source);
            return source;
        },
        createBiquadFilter: () => ({ ...node(), frequency: parameter(), Q: parameter() }),
        createGain: () => ({ ...node(), gain: parameter() }),
    };
    return { output: { context }, sources };
}

test("weather audio retries device acquisition after a failure", () => {
    const { output, sources } = audioOutput();
    let attempts = 0;
    const system = {
        ambientOutput() {
            if (++attempts === 1) throw new Error("Audio device is unavailable");
            return output;
        },
    } as unknown as SoundEffectSystem;
    const audio = new WeatherAudio();
    assert.doesNotThrow(() => audio.update(system, weather(), 0));
    audio.update(system, weather(123), 120);
    assert.equal(attempts, 1);
    assert.equal(sources.length, 0);
    audio.update(system, weather(), 1200);
    assert.equal(sources.length, 1);
    audio.stop();
});

test("stopping weather detaches a pending thunder source without waiting for the audio clock", () => {
    const { output, sources } = audioOutput();
    const system = { ambientOutput: () => output } as unknown as SoundEffectSystem;
    const audio = new WeatherAudio();
    audio.update(system, weather(123), 0);
    assert.equal(sources.length, 2);
    output.context.state = "suspended";
    audio.stop();
    assert.ok(sources.every(source => source.disconnected));
});
