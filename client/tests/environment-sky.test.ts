import { strict as assert } from "node:assert";

import { environmentRegionAt, updateSkyColor } from "../render/render/environment";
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

instanceTilesUseTheirTemplateRegion();
thePlainClientHasABlackVoid();
theSkyFollowsTheAreaUnlessPicked();
roomsOffTheSurfaceMapSitInTheVoid();
console.log("Environment sky tests passed");
