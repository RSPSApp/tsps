import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyTemplateChunks, packTemplateChunk, rotateChunkX, rotateChunkY } from "../common/instance/InstanceTypes";
import { DEFAULT_ENVIRONMENT, resolveHdEnvironmentForArea } from "../game/plugins/hd/HdEnvironment";
import { HdColorGrade } from "../game/plugins/hd/HdColorGrade";
import { HdLegacyLightning } from "../game/plugins/hd/HdLegacyLightning";
import { HdSky, shouldReplaceHdScriptedSky, type HdSkyFrame, type HdSkySettings } from "../game/plugins/hd/HdSky";
import { resolveHdSkyArea } from "../game/plugins/hd/HdSkyAreas";
import { resolveHdSeason, resolveHdSeasonalEnvironment } from "../game/plugins/hd/HdSeasons";
import { HdSceneAreaMask } from "../game/plugins/hd/HdSceneArea";

const noon = Date.parse("2026-06-21T17:00:00Z");
const defaults: HdSkySettings = {
    daylightCycle: "default", nightBrightness: 100, stars: "realistic", nebulae: true,
    moonBehavior: "realistic", moonPhase: "dynamic", customCycleDurationMinutes: 60,
    latitudeDegrees: 41, longitudeDegrees: -74, replaceVanillaSkyboxes: true,
};
const frame: HdSkyFrame = {
    now: noon, perspective: true, scriptedSkybox: false, fogEnabled: true, fogColor: DEFAULT_ENVIRONMENT.fogColor,
};
const world = { instanceActive: false, instanceRegionX: 0, instanceRegionY: 0, instanceTemplateChunks: null };

test("real and accelerated daylight change sky and scene lighting, with controls for night detail", () => {
    const sky = new HdSky();
    sky.update({ ...defaults, daylightCycle: "real_time" }, DEFAULT_ENVIRONMENT, frame);
    assert.ok(sky.enabled && sky.uniforms[1] > 0.9, "the real-time sun is high at New York's solstice noon");
    const daylight = [...sky.directional];
    const midnight = { ...frame, now: noon - 12 * 60 * 60 * 1000 };
    sky.update({ ...defaults, daylightCycle: "real_time", nightBrightness: 0 }, DEFAULT_ENVIRONMENT, midnight);
    assert.ok(sky.uniforms[1] < -0.4);
    assert.notDeepEqual([...sky.directional], daylight);
    const dark = sky.ambient[0];
    sky.update({ ...defaults, daylightCycle: "real_time" }, DEFAULT_ENVIRONMENT, midnight);
    assert.ok(sky.ambient[0] > dark, "night brightness affects scene lighting");
    const customSky = new HdSky();
    const accelerated = { ...defaults, daylightCycle: "custom" as const };
    customSky.update(accelerated, DEFAULT_ENVIRONMENT, frame);
    assert.ok(customSky.uniforms[1] > 0);
    customSky.update(accelerated, DEFAULT_ENVIRONMENT, { ...frame, now: noon + 30 * 60 * 1000 });
    assert.ok(customSky.uniforms[1] < 0, "half the configured duration advances half a game day");
    sky.update({ ...defaults, daylightCycle: "night", stars: "off", nebulae: false, moonPhase: "full_moon", moonBehavior: "static" },
        DEFAULT_ENVIRONMENT, { ...frame, fogEnabled: false });
    assert.ok(sky.enabled);
    assert.ok(Math.abs(sky.uniforms[7] - 0.99) < 1e-6);
    assert.equal(sky.uniforms[11], 0, "disabling fog preserves the sky without atmospheric haze");
    assert.equal(sky.uniforms[33], 0, "stars are off");
    assert.equal(sky.uniforms[34], 0, "nebulae are off");
});

test("unmatched underground rooms retain the upstream default indoor lighting at any time of day", () => {
    for (const [x, z] of [[1240, 1226], [1304, 1290], [1368, 1226]]) {
        const area = resolveHdSkyArea(world, x, z, 0);
        assert.equal(area.hasSky, false, "Cerberus arenas are outside the authored overworld, despite their low coordinates");
        const environment = resolveHdEnvironmentForArea(area, (x >> 6) << 8 | (z >> 6));
        assert.equal(environment.ambient, 1);
        assert.deepEqual(environment.ambientColor, [1, 1, 1]);
        assert.equal(environment.lightStrength, 0.25);
        const sky = new HdSky();
        sky.update({ ...defaults, daylightCycle: "day" }, environment, { ...frame, area });
        const day = [...sky.ambient];
        sky.update({ ...defaults, daylightCycle: "night" }, environment, { ...frame, area });
        assert.equal(sky.enabled, false);
        assert.deepEqual([...sky.ambient], day, "interior lighting cannot follow the outdoor cycle");
    }
});

test("lighting controls update immediately, preserve moody darkness and match a fresh renderer", () => {
    const area = { hasSky: false };
    const indoor = { ...DEFAULT_ENVIRONMENT, name: "interior", ambient: 0.05, ambientColor: [1, 1, 1], lightStrength: 0.1 };
    const indoorFrame = { ...frame, area };
    const sky = new HdSky();
    sky.update(defaults, indoor, indoorFrame);
    const original = [...sky.ambient];
    sky.update({ ...defaults, nightBrightness: 200 }, indoor, indoorFrame);
    assert.deepEqual([...sky.ambient], original, "default night adaptation preserves authored caves");
    const brighter = { ...defaults, darkAreaBrightness: 200, ambientBrightness: 150, directionalBrightness: 0 };
    sky.update(brighter, indoor, indoorFrame);
    assert.ok(sky.ambient.every((value, i) => Math.abs(value - original[i] * 3) < 1e-6));
    assert.deepEqual([...sky.directional], [0, 0, 0]);
    const fresh = new HdSky();
    fresh.update(brighter, indoor, indoorFrame);
    assert.deepEqual([...sky.ambient], [...fresh.ambient], "reload does not change the configured indoor brightness");
    sky.update({ ...brighter, ambientBrightness: 0, minimumAmbientLight: 20 }, indoor, indoorFrame);
    assert.ok(sky.ambient.every(value => Math.abs(value - 0.2) < 1e-6));
    sky.update({ ...brighter, ambientBrightness: 0, minimumAmbientLight: 0 }, indoor, indoorFrame);
    assert.deepEqual([...sky.ambient], [0, 0, 0], "zero ambient and directional illumination still permits a fully dark, torch-lit scene");
    const night = { ...defaults, daylightCycle: "night" as const, nightBrightness: 150 };
    sky.update(night, DEFAULT_ENVIRONMENT, { ...frame, area: { hasSky: true } });
    fresh.update(night, DEFAULT_ENVIRONMENT, { ...frame, area: { hasSky: true } });
    assert.deepEqual([...sky.ambient], [...fresh.ambient]);
});

test("changing night brightness during an area fade never blends back to the previous brightness", () => {
    const first = { hasSky: true, nightExposure: 1 };
    const second = { hasSky: true, nightExposure: 1.5 };
    const dark = { ...defaults, daylightCycle: "night" as const, nightBrightness: 0 };
    const bright = { ...dark, nightBrightness: 200 };
    const live = new HdSky(), fresh = new HdSky();
    live.update(dark, DEFAULT_ENVIRONMENT, { ...frame, area: first });
    live.update(dark, DEFAULT_ENVIRONMENT, { ...frame, area: second, now: noon + 100 });
    for (const delta of [200, 300]) {
        const nextFrame = { ...frame, area: second, now: noon + delta };
        live.update(bright, DEFAULT_ENVIRONMENT, nextFrame);
        fresh.update(bright, DEFAULT_ENVIRONMENT, nextFrame);
        assert.deepEqual([...live.ambient], [...fresh.ambient], "the brightness slider applies immediately during a transition");
        assert.deepEqual([...live.directional], [...fresh.directional]);
    }
});

test("daylight keeps the sky gradient at any fog height and with fog disabled", () => {
    for (const fog of [{ fogEnabled: true, fogHeight: 16 }, { fogEnabled: true, fogHeight: 0 }, { fogEnabled: false, fogHeight: 0 }]) {
        const sky = new HdSky();
        sky.update({ ...defaults, daylightCycle: "day" }, DEFAULT_ENVIRONMENT, { ...frame, ...fog });
        assert.ok(sky.enabled);
        assert.notDeepEqual([...sky.uniforms.subarray(8, 11)], [...sky.uniforms.subarray(12, 15)]);
    }
});

test("a finite fog ring can tint the horizon without tinting the upper sky", () => {
    const sky = new HdSky();
    const options = { ...defaults, daylightCycle: "day" as const };
    sky.update(options, DEFAULT_ENVIRONMENT, { ...frame, fogEnabled: false });
    const clear = [...sky.uniforms.subarray(8, 15)];
    sky.update(options, DEFAULT_ENVIRONMENT, { ...frame, fogEnabled: true, fogHeight: 16 });
    assert.notDeepEqual([...sky.uniforms.subarray(8, 11)], clear.slice(0, 3));
    assert.deepEqual([...sky.uniforms.subarray(12, 15)], clear.slice(4));
});

test("disabling fog during an area transition clears the previous sky haze immediately", () => {
    const sky = new HdSky();
    const options = { ...defaults, daylightCycle: "day" as const };
    const firstArea = { hasSky: true, profile: { skyFogDensity: 4 } };
    const nextArea = { hasSky: true, profile: { skyFogDensity: 1 } };
    sky.update(options, DEFAULT_ENVIRONMENT, { ...frame, area: firstArea, fogHeight: 16 });
    assert.equal(sky.uniforms[11], 4);
    sky.update(options, DEFAULT_ENVIRONMENT, { ...frame, area: nextArea, now: noon + 100, fogEnabled: false });
    assert.ok(sky.enabled);
    assert.equal(sky.uniforms[11], 0);
    assert.notDeepEqual([...sky.uniforms.subarray(8, 11)], [...sky.uniforms.subarray(12, 15)]);
});

test("legacy brightness scales light strength without changing sky color or display gamma", () => {
    const sky = new HdSky();
    for (const daylightCycle of ["off", "day"] as const) {
        const options = { ...defaults, daylightCycle };
        sky.update(options, DEFAULT_ENVIRONMENT, frame);
        const baseline = [...sky.ambient, ...sky.directional];
        const skyColors = [...sky.uniforms];
        sky.update({ ...options, useLegacyBrightness: true, legacyBrightness: 10 }, DEFAULT_ENVIRONMENT, frame);
        assert.deepEqual([...sky.ambient, ...sky.directional], baseline.map(value => value / 2));
        assert.deepEqual([...sky.uniforms], skyColors);
    }
    const grade = new HdColorGrade();
    grade.update({ brightness: 125, useLegacyBrightness: true }, 0);
    assert.equal(grade.adjustments[2], 1);
});

test("legacy lightning fades between strikes and clears when leaving a lightning area", () => {
    const lightning = new HdLegacyLightning(() => 1);
    assert.equal(lightning.update(0, true), 0);
    assert.equal(lightning.update(16_999, true), 0);
    assert.equal(lightning.update(17_000, true), 7);
    assert.equal(lightning.update(17_050, true), 3);
    assert.equal(lightning.update(17_088, true), 0);
    assert.equal(lightning.update(34_000, false), 0);
    assert.equal(lightning.update(34_010, true), 0);
});

test("overworld lighting uses the selected season and keeps regional shadow angles", () => {
    const options = { ...defaults, daylightCycle: "off", disableEnvironmentalLighting: true } as const;
    const region = { ...DEFAULT_ENVIRONMENT, name: "interior", ambient: 0.25, lightPitch: 20, lightYaw: 90 };
    const sky = new HdSky();
    const winter = new HdSky();
    winter.update({ ...defaults, daylightCycle: "off" }, resolveHdSeasonalEnvironment(DEFAULT_ENVIRONMENT, "WINTER"), frame);
    const areaFrame: HdSkyFrame = { ...frame, season: "WINTER", area: { hasSky: false } };
    sky.update(defaults, region, areaFrame);
    const regionalDirection = [...sky.lightDirection];
    const regionalLight = [...sky.ambient];
    sky.update(options, region, areaFrame);
    assert.deepEqual([...sky.ambient], [...winter.ambient]);
    assert.deepEqual([...sky.lightDirection], regionalDirection);
    sky.update(options, region, { ...areaFrame, area: { hasSky: false, forceLighting: true } });
    assert.deepEqual([...sky.ambient], regionalLight);
});

test("authored areas preserve quest conditions, scripted sky selection, and instance rotation", () => {
    const vars = { getVarbit: (id: number) => id === 15464 ? 130 : 0, getVarp: () => 0 };
    const moonlit = resolveHdSkyArea({ ...world, osrsClient: { varManager: vars } }, 3564, 3289, 0);
    assert.equal(moonlit.profile, "BLOOD_MOON");
    assert.notDeepEqual(resolveHdSkyArea(world, 3564, 3289, 0).profile, moonlit.profile);

    const blackCave = resolveHdSkyArea(world, 2996, 7850, 0);
    assert.ok(!blackCave.hasSky && blackCave.hiddenVanillaSkybox);
    assert.ok(shouldReplaceHdScriptedSky(defaults, blackCave));
    assert.ok(!shouldReplaceHdScriptedSky({ replaceVanillaSkyboxes: false }, blackCave));
    const ordinary = resolveHdSkyArea(world, 3211, 3423, 0);
    assert.ok(ordinary.hasSky && !shouldReplaceHdScriptedSky(defaults, ordinary));
    const sky = new HdSky();
    sky.update(defaults, DEFAULT_ENVIRONMENT, { ...frame, area: ordinary, scriptedSkybox: true });
    assert.equal(sky.enabled, false);
    sky.update(defaults, DEFAULT_ENVIRONMENT, { ...frame, area: ordinary });
    assert.equal(sky.enabled, true);
    sky.update({ ...defaults, daylightCycle: "off" }, DEFAULT_ENVIRONMENT, { ...frame, area: ordinary });
    assert.equal(sky.enabled, false);

    const sourceX = 2117, sourceZ = 4803, rotation = 1;
    const chunks = createEmptyTemplateChunks();
    chunks[2][0][0] = packTemplateChunk(0, sourceX >> 3, sourceZ >> 3, rotation);
    const instance = { instanceActive: true, instanceRegionX: 1006, instanceRegionY: 506, instanceTemplateChunks: chunks };
    const targetX = 8000 + rotateChunkX(sourceX & 7, sourceZ & 7, rotation);
    const targetZ = 4000 + rotateChunkY(sourceX & 7, sourceZ & 7, rotation);
    const direct = resolveHdSkyArea(world, sourceX, sourceZ, 0);
    assert.ok(typeof direct.profile === "object" && direct.profile.parent === "VOID");
    assert.equal(resolveHdSkyArea(instance, targetX, targetZ, 2), direct);
});

test("automatic seasons use the selected UTC hemisphere and honor regional lighting overrides", () => {
    const september = new Date("2026-09-01T00:00:00Z");
    const june = new Date("2026-06-01T00:00:00Z");
    assert.equal(resolveHdSeason({ seasonalTheme: "AUTOMATIC", seasonalHemisphere: "NORTHERN" }, september), "AUTUMN");
    assert.equal(resolveHdSeason({ seasonalTheme: "AUTOMATIC", seasonalHemisphere: "SOUTHERN" }, september), "SUMMER");
    assert.equal(resolveHdSeason({ seasonalTheme: "AUTOMATIC", seasonalHemisphere: "SOUTHERN" }, june), "WINTER");
    assert.equal(resolveHdSeason({ seasonalTheme: "SUMMER", seasonalHemisphere: "SOUTHERN" }, june), "SUMMER");
    assert.equal(resolveHdSeasonalEnvironment(DEFAULT_ENVIRONMENT, "AUTUMN").fogDepth, 15);
    assert.deepEqual(resolveHdSeasonalEnvironment(DEFAULT_ENVIRONMENT, "WINTER").fogColor, [184 / 255, 197 / 255, 219 / 255]);
    const dungeon = { ...DEFAULT_ENVIRONMENT, name: "interior" };
    assert.equal(resolveHdSeasonalEnvironment(dungeon, "WINTER"), dungeon);
});

test("area hiding keeps outdoor terrain, area exceptions, and compatible instance layouts", () => {
    const mask = new HdSceneAreaMask();
    mask.update(world, true, 3211, 3423, 0);
    assert.equal(mask.activeArea, "MAINLAND");
    assert.ok(mask.visible(2865, 3374, 0), "Distant outdoor scenery stays visible");
    assert.ok(!mask.visible(3211, 9423, 0), "Duplicated dungeon terrain stays hidden");

    mask.update(world, true, 1345, 9310, 0);
    assert.equal(mask.activeArea, "MASTERING_MIXOLOGY");
    assert.ok(mask.visible(1345, 9303, 0), "The authored unhide strip remains visible from inside");
    assert.ok(!mask.visible(1345, 9340, 0));
    assert.equal(mask.update(world, true, 1346, 9310, 0), false, "Moving within the area does not invalidate cached shadows");
    mask.update(world, true, 1345, 9303, 0);
    assert.notEqual(mask.activeArea, "MASTERING_MIXOLOGY", "The unhide strip cannot select the area");
    mask.update(world, true, 1345, 9310, 0);
    assert.equal(mask.update(world, false, 1345, 9310, 0), true);
    assert.ok(mask.visible(4000, 4000, 1), "Disabling area hiding releases all geometry");
    assert.equal(mask.uniforms[0], 0);

    const chunks = createEmptyTemplateChunks();
    chunks[0][0][0] = packTemplateChunk(0, 1344 >> 3, 9304 >> 3, 0);
    const instance = { instanceActive: true, instanceRegionX: 1006, instanceRegionY: 1506, instanceTemplateChunks: chunks };
    mask.update(instance, true, 8001, 12006, 0);
    assert.equal(mask.activeArea, "MASTERING_MIXOLOGY");
    assert.ok(mask.visible(8001, 12006, 0));
    assert.ok(!mask.visible(8001, 12032, 0));
    const rotated = createEmptyTemplateChunks();
    rotated[0][0][0] = packTemplateChunk(0, 1344 >> 3, 9304 >> 3, 1);
    mask.update({ ...instance, instanceTemplateChunks: rotated }, true, 8001, 12006, 0);
    assert.equal(mask.activeArea, undefined, "Noncontiguous or rotated instances keep their complete local scene");
    assert.equal(mask.uniforms[0], 0);
});
