import assert from "node:assert/strict";
import {
    buildDeviceSignature,
    detectRenderCapabilities,
    getDeviceProfile,
    resetRenderCapabilitiesForTests,
    type RenderCapabilities,
} from "../game/performance/DeviceProfile";

const facts = {
    handheld: true,
    ios: false,
    phone: true,
    coarsePointer: true,
    cores: 8,
    coresKnown: true,
    deviceMemoryGb: 8,
};

const caps: RenderCapabilities = {
    webgl2: true,
    maxTextureSize: 8192,
    maxArrayTextureLayers: 512,
    maxSamples: 4,
    maxRenderbufferSize: 8192,
    maxAnisotropy: 16,
    compressedFormats: ["WEBGL_compressed_texture_astc"],
    webgpu: true,
    signature: "gl2:8192:512:4:8192:16:astc:gpu",
};

const signature = buildDeviceSignature(facts, caps);
assert.match(signature, /^v4:mobile:coarse:5-8:8\+:/);
assert.equal(signature, buildDeviceSignature({ ...facts }, { ...caps }), "the signature is stable for equal facts");
assert.notEqual(signature, buildDeviceSignature({ ...facts, deviceMemoryGb: 4 }, caps),
    "memory is bucketed into the signature");
assert.notEqual(signature, buildDeviceSignature({ ...facts, cores: 4 }, caps),
    "cores are bucketed into the signature");
assert.notEqual(signature, buildDeviceSignature(facts, { ...caps, maxArrayTextureLayers: 256, signature: "gl2:8192:256:4:8192:16:astc:gpu" }),
    "capability changes invalidate the cached tier");

const profile = getDeviceProfile(facts, caps);
assert.equal(profile.platform, "android");
assert.equal(profile.capabilities.maxArrayTextureLayers, 512);
assert.equal(profile.signature, signature);

const ios = getDeviceProfile({ ...facts, ios: true, phone: false }, caps);
assert.equal(ios.platform, "ios", "iOS gets its own platform label for diagnostics");
const desktop = getDeviceProfile({ ...facts, handheld: false, phone: false, coarsePointer: false }, caps);
assert.equal(desktop.platform, "desktop");

// No document in this process: the capability reader must be a safe, testable no-op.
resetRenderCapabilitiesForTests();
const empty = detectRenderCapabilities();
assert.equal(empty.webgl2, false);
assert.equal(empty.maxTextureSize, 0);
assert.equal(empty.signature, "none");

console.log("device profile: stable signature, buckets, capability invalidation and no-document fallback");
