import { strict as assert } from "node:assert";

import { environmentAt, environmentRegionAt, updateSkyColor } from "../render/render/environment";
import { HdConfig, readHdOptions } from "../game/plugins/hd/HdConfig";
import { HD_SURFACE_ENVIRONMENT_FLOATS, resolveHdSceneCausticsLayer, writeHdSurfaceEnvironment } from "../game/plugins/hd/HdSurfaceEnvironment";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { setSkyColor } from "../render/render/settings";

// A packed REBUILD_REGION template chunk (see client/common/instance/InstanceTypes.ts).
const pack = (plane: number, chunkX: number, chunkY: number, rotation = 0) =>
    ((plane & 3) << 24) | ((chunkX & 0x3ff) << 14) | ((chunkY & 0x7ff) << 3) | ((rotation & 3) << 1);

function host(overrides: Record<string, unknown> = {}): any {
    return {
        instanceActive: false, instanceTemplateChunks: null, instanceRegionX: 0, instanceRegionY: 0,
        skyColor: new Float32Array([185 / 255, 214 / 255, 1, 1]), skyColorOverride: false,
        playerPosUni: new Float32Array([0, 0]),
        // The area's sky only applies while a plugin draws an atmosphere; here the GPU plugin is on.
        osrsClient: { clientPlugins: { gpuSettings: () => ({}), hdEnabled: () => false } },
        ...overrides,
    };
}

function instanceTilesUseTheirTemplateRegion(): void {
    // A Gauntlet room copied from chunk (232, 704) - region 7512 - into scene chunk (6, 6).
    const chunks = Array.from({ length: 4 }, () => Array.from({ length: 13 }, () => new Array(13).fill(-1)));
    chunks[1][6][6] = pack(1, 232, 704, 2);
    const regionX = 1030;
    const regionY = 210;
    const inside = host({ instanceActive: true, instanceTemplateChunks: chunks, instanceRegionX: regionX, instanceRegionY: regionY });
    const tileX = regionX * 8 + 3;
    const tileY = regionY * 8 + 5;
    assert.equal(environmentRegionAt(inside, tileX, tileY), 7512, "the Gauntlet room's own region");
    assert.equal(environmentRegionAt(inside, tileX + 8, tileY), (((tileX + 8) >> 6) << 8) | (tileY >> 6),
        "an empty chunk falls back to where it is");
    assert.equal(environmentRegionAt(host(), 3222, 3218), 12850, "the normal map uses its own region");
}

function theSkyFollowsTheAreaUnlessPicked(): void {
    const chunks = Array.from({ length: 4 }, () => Array.from({ length: 13 }, () => new Array(13).fill(-1)));
    chunks[1][6][6] = pack(1, 232, 704);
    const renderer = host({ instanceActive: true, instanceTemplateChunks: chunks, instanceRegionX: 1030, instanceRegionY: 210,
        playerPosUni: new Float32Array([1030 * 8 + 4, 210 * 8 + 4]) });
    for (let frame = 0; frame < 60; frame++) updateSkyColor(renderer);
    // 117HD's THE_GAUNTLET: fog colour (9, 6, 6).
    assert.deepEqual(Array.from(renderer.skyColor.slice(0, 3), (c: number) => Math.round(c * 255)), [9, 6, 6]);

    setSkyColor(renderer, 9, 6, 6);
    assert.equal(renderer.skyColorOverride, false, "the panel echoing the current colour isn't a pick");
    setSkyColor(renderer, 9, 6, 6, true);
    assert.equal(renderer.skyColorOverride, true, "a saved choice still overrides when it matches the current area");
    setSkyColor(renderer, 255, 0, 0);
    assert.equal(renderer.skyColorOverride, true);
    updateSkyColor(renderer);
    assert.equal(Math.round(renderer.skyColor[0] * 255), 255, "a picked colour stays");
}

function roomsOffTheSurfaceMapSitInTheVoid(): void {
    const theatre = host({ playerPosUni: new Float32Array([2008, 4762]) });
    for (let frame = 0; frame < 60; frame++) updateSkyColor(theatre);
    assert.deepEqual(Array.from(theatre.skyColor.slice(0, 3), (c: number) => Math.round(c * 255)), [0, 0, 0], "the Mime's theatre");

    const surface = host({ playerPosUni: new Float32Array([3222, 3218]) });
    for (let frame = 0; frame < 60; frame++) updateSkyColor(surface);
    assert.equal(Math.round(surface.skyColor[0] * 255), 185, "Lumbridge keeps its sky");
}

// The native client has no sky colour: with no GPU plugin, 117 HD or Distant World fog, the void
// is black everywhere, and each of those brings the area's colour back.
function thePlainClientHasABlackVoid(): void {
    const plugins = { gpuSettings: (): unknown => undefined, hdEnabled: () => false,
        scenerySettings: (): any => undefined };
    const lumbridge = host({ playerPosUni: new Float32Array([3222, 3218]), osrsClient: { clientPlugins: plugins } });
    for (let frame = 0; frame < 60; frame++) updateSkyColor(lumbridge);
    assert.deepEqual(Array.from(lumbridge.skyColor.slice(0, 3)), [0, 0, 0], "no plugin: black void");

    lumbridge.skyColorOverride = true;
    lumbridge.skyColor.set([1, 0, 0]);
    updateSkyColor(lumbridge);
    assert.equal(lumbridge.skyColor[0], 1, "a picked colour still stays");
    lumbridge.skyColorOverride = false;

    for (const enable of [
        () => { plugins.hdEnabled = () => true; },
        () => { plugins.hdEnabled = () => false; plugins.scenerySettings = () => ({ fog: { mode: "relative", endFraction: 1, fadeFraction: 0.5 } }); },
    ]) {
        enable();
        for (let frame = 0; frame < 60; frame++) updateSkyColor(lumbridge);
        assert.equal(Math.round(lumbridge.skyColor[0] * 255), 185, "an atmosphere plugin brings Lumbridge's sky back");
    }
    plugins.scenerySettings = () => ({ fog: { mode: "off" } });
    for (let frame = 0; frame < 60; frame++) updateSkyColor(lumbridge);
    assert.deepEqual(Array.from(lumbridge.skyColor.slice(0, 3)), [0, 0, 0], "Distant World with fog off: black again");
}

function hdUsesExactEnvironmentRows(): void {
    const settings = { seasonalTheme: "SUMMER", seasonalHemisphere: "NORTHERN" };
    const withHd = (varbit = 0) => ({
        clientPlugins: { hdSettings: () => settings },
        varManager: { getVarbit: () => varbit, getVarp: () => 0 },
    });
    const normal = environmentAt(host({ osrsClient: withHd() }), 3494, 3488);
    const bloodMoon = environmentAt(host({ osrsClient: withHd(130) }), 3494, 3488);
    assert.equal(normal.name, "MORYTANIA");
    assert.deepEqual(normal.fogColor.map(channel => Math.round(channel * 255)), [30, 49, 75]);
    assert.deepEqual(bloodMoon.fogColor.map(channel => Math.round(channel * 255)), [59, 23, 21]);
    assert.equal(normal.fogDepth, 40);
    assert.equal(bloodMoon.fogDepth, 20);
    assert.equal(bloodMoon.groundFogOpacity, 0.7);
    assert.equal(bloodMoon.ambient, 1);

    const chunks = Array.from({ length: 4 }, () => Array.from({ length: 13 }, () => new Array(13).fill(-1)));
    chunks[2][6][6] = pack(1, 232, 704, 2);
    const gauntlet = environmentAt(host({ osrsClient: withHd(), getPlayerRawPlane: () => 2,
        instanceActive: true, instanceTemplateChunks: chunks, instanceRegionX: 1030, instanceRegionY: 210 }),
        1030 * 8 + 3, 210 * 8 + 4);
    assert.equal(gauntlet.name, "THE_GAUNTLET_NORMAL");
    assert.equal(gauntlet.ambient, 1.65);
    assert.equal(gauntlet.lightPitch, -80);
    assert.equal(gauntlet.lightYaw, 190);

    const raids = environmentAt(host({ osrsClient: withHd() }), 3232, 5728);
    assert.equal(raids.name, "CHAMBERS_OF_XERIC");
    assert.equal(raids.allowRoofShadows, false);
}

function authoredSurfaceEnvironmentKeepsZeroStrengthAndSkyFallbacks(): void {
    const settings = readHdOptions(new ConfigManager().getConfig(HdConfig));
    const renderer = host({ osrsClient: { clientPlugins: { hdSettings: () => settings } } });
    const uniform = new Float32Array(HD_SURFACE_ENVIRONMENT_FLOATS);
    const hunterGuild = environmentAt(renderer, 1540, 9410);
    assert.equal(hunterGuild.name, "HUNTER_GUILD");
    assert.deepEqual(hunterGuild.waterColor?.map(channel => Math.round(channel * 255)), [15, 30, 56]);
    writeHdSurfaceEnvironment(uniform, 0, hunterGuild, true);
    assert.equal(uniform[3], 1);
    assert.equal(uniform[7], 50);
    assert.equal(uniform[11], 0);

    const foundry = environmentAt(renderer, 3345, 11470);
    assert.equal(foundry.name, "GIANTS_FOUNDRY");
    writeHdSurfaceEnvironment(uniform, 0, foundry, true);
    assert.equal(uniform[3], 0, "the regular reflection color follows the configured sky");
    assert.equal(uniform[7], 30);
    assert.ok(uniform[4] < uniform[5] && uniform[5] < uniform[6]);
    assert.equal(uniform[6], 1);

    const altar = environmentAt(renderer, 3208, 4808);
    assert.equal(altar.name, "TRUE_BLOOD_ALTAR");
    writeHdSurfaceEnvironment(uniform, 0, altar, true);
    assert.equal(uniform[7], 0, "an authored zero does not fall back to the sunlight strength");
    assert.equal(uniform[11], 3);
    assert.ok(uniform[8] > uniform[9] && uniform[9] === uniform[10]);
    writeHdSurfaceEnvironment(uniform, 0, altar, false);
    assert.deepEqual([...uniform.slice(4)], [1, 1, 1, 1, 0, 0, 0, 0]);
}

function underwaterAreasEnableCausticLightingOnGeometry(): void {
    const settings = readHdOptions(new ConfigManager().getConfig(HdConfig));
    const renderer = host({ osrsClient: { clientPlugins: { hdSettings: () => settings } } });
    const areas = [
        ["TEMPLE_OF_THE_EYE", 3614, 9488, 0],
        ["MOGRE_CAMP", 2976, 9504, 0],
        ["HARMONY_ISLAND_UNDERWATER_TUNNEL", 3809, 9247, 1],
        ["FOSSIL_ISLAND_UNDERWATER_AREA", 3775, 10271, 0],
        ["CORAL_NURSERY", 3295, 8863, 0],
        ["RED_REEF_UNDERWATER", 2847, 8927, 0],
    ] as const;
    for (const [name, x, z, plane] of areas) {
        const region = environmentAt({ ...renderer, getPlayerRawPlane: () => plane }, x, z);
        assert.equal(region.name, name);
        assert.equal(resolveHdSceneCausticsLayer(region, true, 17), 17, name);
        assert.equal(resolveHdSceneCausticsLayer(region, false, 17), 0, name);
        assert.equal(resolveHdSceneCausticsLayer(region, true, 0), 0, "unloaded textures stay inactive");
        const uniform = new Float32Array(HD_SURFACE_ENVIRONMENT_FLOATS);
        writeHdSurfaceEnvironment(uniform, 0, region, true);
        assert.equal(uniform[7], region.waterCausticsStrength ?? region.lightStrength);
    }
    assert.equal(resolveHdSceneCausticsLayer(environmentAt(renderer, 3211, 3423), true, 17), 0, "Varrock is above water");

    const spectator = { ...renderer, getPlayerRawPlane: () => 0,
        osrsClient: { ...renderer.osrsClient, getCameraTargetPosition: () => ({ level: 1 }) } };
    assert.equal(environmentAt(spectator, 3809, 9247).name, "HARMONY_ISLAND_UNDERWATER_TUNNEL");
}

instanceTilesUseTheirTemplateRegion();
thePlainClientHasABlackVoid();
theSkyFollowsTheAreaUnlessPicked();
roomsOffTheSurfaceMapSitInTheVoid();
hdUsesExactEnvironmentRows();
authoredSurfaceEnvironmentKeepsZeroStrengthAndSkyFallbacks();
underwaterAreasEnableCausticLightingOnGeometry();
console.log("Environment sky tests passed");
