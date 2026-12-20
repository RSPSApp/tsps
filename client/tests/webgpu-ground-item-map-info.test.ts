import "./browser-self";
import { strict as assert } from "node:assert";

import type { SdMapData } from "../render/loader/SdMapData";
import { groundItemMapInfo } from "../render/webgpu/overlays/GroundItemMeshes";

// WebGPU ground item meshes kept every loaded square's whole SdMapData, so a square's geometry
// arrays (several MB each) outlived the GPU upload: 42 MB at the Grand Exchange on a phone preset,
// on top of what an iPhone tab may hold. They keep only what the item meshes read.
const heightMapTextureData = new Int16Array(4);
const waterMaskTextureData = new Uint8Array(4);
const square = {
    mapX: 50, mapY: 53, renderPosX: 1, renderPosY: 2, borderSize: 6, heightMapSize: 76,
    heightMapTextureData, waterMaskTextureData,
    vertices: new Uint8Array(1 << 20), indices: new Int32Array(1 << 18),
    loc: { vertices: new Uint8Array(1 << 20), indices: new Int32Array(1 << 18) },
} as unknown as SdMapData;

const info = groundItemMapInfo(square);
assert.deepEqual(Object.keys(info).sort(), [
    "borderSize", "heightMapSize", "heightMapTextureData", "mapX", "mapY", "renderPosX", "renderPosY",
    "waterMaskTextureData",
]);
assert.equal(info.heightMapTextureData, heightMapTextureData, "small textures are kept, not copied");
assert.equal(info.waterMaskTextureData, waterMaskTextureData);
assert.ok(!Object.values(info).some((value) => ArrayBuffer.isView(value) && value.byteLength > 1024),
    "no geometry array is retained");

console.log("webgpu-ground-item-map-info: ok");
