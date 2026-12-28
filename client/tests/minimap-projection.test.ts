import assert from "node:assert/strict";
import { createMinimapGeometry } from "../game/scene/minimapProjection";
import { MinimapRaster } from "../widgets/gl/minimapRaster";

const minimap = createMinimapGeometry({
    plane: 0, scale: 1, zoom: 2, cameraYaw: 0, middleX: 100, middleY: 100,
    worldX: 3200, worldY: 3200, centerX: 100, centerY: 100,
    project: (x, y) => ({ x: 100 + x / 2, y: 100 + y / 2 }),
    contains: (x, y) => Math.hypot(x - 100, y - 100) < 70,
});
assert.deepEqual(minimap.worldToMinimap(3219, 3200), [138, 100]);
assert.deepEqual(minimap.worldToMinimap(3239, 3200), [178, 100], "zoomed out, the reach is still 80 minimap pixels");
assert.equal(minimap.worldToMinimap(3240, 3200), undefined);
assert.equal(minimap.worldToMinimap(3232, 3224), undefined, "the cutoff is radial");
assert.deepEqual(minimap.worldToMinimap(3200.7, 3199.3), [101, 101], "whole minimap pixels, towards the middle");
assert.deepEqual(minimap.projectMarker?.(3221, 3200), { x: 142, y: 100, edge: false, angle: 0 });
const edge = minimap.projectMarker?.(3300, 3200);
assert.ok(edge?.edge && edge.x > 163 && edge.x < 164);
assert.equal(edge.y, 100);

const zoomedIn = createMinimapGeometry({
    plane: 0, scale: 1, zoom: 8, cameraYaw: 0, middleX: 100, middleY: 100,
    worldX: 3200, worldY: 3200, centerX: 100, centerY: 100,
    project: (x, y) => ({ x: 100 + x * 2, y: 100 + y * 2 }),
    contains: (x, y) => Math.hypot(x - 100, y - 100) < 70,
});
assert.deepEqual(zoomedIn.worldToMinimap(3209, 3200), [172, 100], "RuneLite does not clip against the mask");
assert.equal(zoomedIn.worldToMinimap(3210, 3200), undefined, "zoomed in, ten tiles are 80 minimap pixels");
assert.equal(zoomedIn.projectMarker?.(3210, 3200)?.edge, true);

// A marked tile's outline follows the tile the minimap draws, at any zoom, position and interface scale.
for (const scale of [1, 1.5, 2]) for (const zoom of [2, 2.75, 4, 8]) for (const [x, y] of [[32.5, 32.5], [32.3, 31.8]]) {
    const terrain = new Uint32Array(64 * 64 * 2);
    terrain[(34 * 64 + 35) * 2] = 0xff;
    const raster = new MinimapRaster();
    const fineX = Math.floor(x * 128), fineY = Math.floor(y * 128);
    raster.update([{ baseX: 0, baseY: 0, size: 64, terrain, walls: new Uint8Array(), sprites: new Int16Array() }],
        undefined, { fineX, fineY, zoom, maskWidth: 152, maskHeight: 152 });
    const red = [...raster.pixels.keys()].filter((i) => raster.pixels[i] === 0xff0000ff);
    const columns = red.map((i) => (i % raster.side) - 84), rows = red.map((i) => Math.floor(i / raster.side) - 84);
    const geometry = createMinimapGeometry({ plane: 0, scale, zoom, cameraYaw: 0, middleX: 10, middleY: 20,
        worldX: fineX / 128, worldY: fineY / 128, centerX: 10, centerY: 20, project: () => ({ x: 0, y: 0 }), contains: () => true });
    const [west, north] = geometry.worldToMinimap(35, 35)!, [east, south] = geometry.worldToMinimap(36, 34)!;
    const edges = [(west - 10) / scale, (east - 10) / scale, (north - 20) / scale, (south - 20) / scale];
    const drawn = [Math.min(...columns), Math.max(...columns) + 1, Math.min(...rows), Math.max(...rows) + 1];
    assert.ok(edges.every(Number.isInteger), `scale ${scale} zoom ${zoom}: ${edges}`);
    // The client rounds the ground's tile edges twice, which shows between whole zooms.
    const limit = Number.isInteger(zoom) ? 1 : 2;
    edges.forEach((edge, i) => assert.ok(Math.abs(edge - drawn[i]) <= limit, `zoom ${zoom} at ${x},${y}: ${edges} against ${drawn}`));
}

// The camera turns it with the ground: a quarter turn puts east where relativeToScreen does.
const turned = createMinimapGeometry({ plane: 0, scale: 1, zoom: 4, cameraYaw: 512, middleX: 0, middleY: 0,
    worldX: 0, worldY: 0, centerX: 0, centerY: 0, project: () => ({ x: 0, y: 0 }), contains: () => true });
assert.deepEqual(turned.worldToMinimap(5, 0)!.map((v) => Math.abs(v + 20) <= 1 || Math.abs(v) <= 1), [true, true]);
assert.ok(turned.worldToMinimap(5, 0)![1] < -18);
