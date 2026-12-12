import assert from "node:assert/strict";
import {
    getCappedTextureIdIndexMap,
    getCappedTextureIds,
    getTextureLayerLimit,
    setTextureLayerLimit,
} from "../render/loader/TextureAtlasBudget";

const loader = {
    getTextureIds: () => Array.from({ length: 300 }, (_, index) => index + 1),
    isSd: () => true,
};

setTextureLayerLimit(128);
assert.equal(getTextureLayerLimit(), 128);
assert.equal(getCappedTextureIds(loader).length, 127, "layer 0 is the white fallback");
const map = getCappedTextureIdIndexMap(loader);
assert.equal(map.size, 127);
assert.equal(map.get(1), 1);
assert.equal(map.get(127), 127);
assert.equal(map.has(128), false, "ids past the budget are untextured, not accidentally mapped");
assert.equal(map.has(300), false);

setTextureLayerLimit(256);
assert.equal(getCappedTextureIds(loader).length, 255);
assert.equal(getCappedTextureIdIndexMap(loader).get(255), 255);

setTextureLayerLimit(99999);
assert.equal(getTextureLayerLimit(), 1024, "the shared limit never exceeds MAX_TEXTURES");
assert.equal(getCappedTextureIds(loader).length, 300, "the loader can have fewer textures than the ceiling");

setTextureLayerLimit(1);
assert.equal(getTextureLayerLimit(), 2, "there is always white plus at least one real layer");

console.log("texture atlas budget: stable layer order, cap and untextured overflow");
