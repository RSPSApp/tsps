import assert from "node:assert/strict";
import test from "node:test";

import {
    GpuMemoryTracker,
    estimateGpuTextureBytes,
    instrumentGpuDevice,
    instrumentPicoApp,
    trackPicoTextureResource,
    trackRawGlTexture,
    untrackRawGlTexture,
    updateRawGlTexture,
} from "../game/diagnostics/GpuMemoryTracker";

test("gpu memory tracker adds, resizes, reclassifies and removes resource bytes", () => {
    const tracker = new GpuMemoryTracker();
    const texture: any = {
        width: 64,
        height: 32,
        depth: 4,
        mipmaps: false,
        deleted: 0,
        delete() {
            this.deleted++;
            this.width = 0;
            this.height = 0;
        },
        resize(w: number, h: number, d?: number) {
            this.width = w;
            this.height = h;
            this.depth = d ?? this.depth;
            return this;
        },
    };
    tracker.track(
        texture,
        "tex",
        64 * 32 * 4 * 4,
        ["delete", "resize"],
        () => texture.width * texture.height * 4 * Math.max(1, texture.depth),
    );
    let snapshot = tracker.snapshot();
    assert.equal(snapshot.textureBytes, 32_768);
    assert.equal(snapshot.textureCount, 1);
    assert.equal(snapshot.framebufferBytes, 0);

    texture.resize(128, 64, 2);
    snapshot = tracker.snapshot();
    assert.equal(snapshot.textureBytes, 128 * 64 * 4 * 2);
    assert.equal(snapshot.textureCount, 1);

    tracker.reclassify(texture, "fb");
    snapshot = tracker.snapshot();
    assert.equal(snapshot.textureBytes, 0);
    assert.equal(snapshot.textureCount, 0);
    assert.equal(snapshot.framebufferBytes, 65_536);
    assert.equal(snapshot.framebufferCount, 1);

    tracker.reclassify(texture, "buf");
    snapshot = tracker.snapshot();
    assert.equal(snapshot.bufferBytes, 65_536);
    assert.equal(snapshot.framebufferBytes, 0);

    texture.delete();
    snapshot = tracker.snapshot();
    assert.equal(snapshot.bufferBytes, 0);
    assert.equal(snapshot.bufferCount, 0);
    assert.equal(texture.deleted, 1);

    tracker.markContextLost();
    assert.equal(tracker.snapshot().stale, true);
    tracker.markContextRestored();
    assert.equal(tracker.snapshot().stale, false);

    const raw: any = { tex: {} };
    trackRawGlTexture(raw, 100, 50, tracker);
    assert.equal(tracker.snapshot().textureBytes, 100 * 50 * 4);
    assert.equal(tracker.snapshot().textureCount, 1);
    updateRawGlTexture(raw, 200, 50, tracker);
    assert.equal(tracker.snapshot().textureBytes, 200 * 50 * 4);
    untrackRawGlTexture(raw, tracker);
    assert.equal(tracker.snapshot().textureBytes, 0);
    assert.equal(tracker.snapshot().textureCount, 0);
});

test("pico texture/array and app factory instrument texture, buffer and framebuffer estimates", () => {
    const tracker = new GpuMemoryTracker();
    const arrayTexture: any = {
        width: 128,
        height: 128,
        depth: 4,
        mipmaps: false,
        delete() {},
    };
    trackPicoTextureResource(arrayTexture, tracker);
    assert.equal(tracker.snapshot().textureBytes, 128 * 128 * 4 * 4);
    assert.equal(tracker.snapshot().textureCount, 1);

    const created: any[] = [];
    const texture = () => {
        const tex: any = { width: 64, height: 64, depth: 1, mipmaps: false, delete() {} };
        created.push(tex);
        return tex;
    };
    const app: any = {
        createTexture2D: () => texture(),
        createTextureArray: () => texture(),
        createTexture3D: () => texture(),
        createCubemap: () => texture(),
        createRenderbuffer: (width: number, height: number, _format: number, samples: number) => ({
            width,
            height,
            samples: Math.max(0, samples),
            internalFormat: 0,
            delete() {},
        }),
        createVertexBuffer: () => ({ byteLength: 1024, delete() {} }),
        createIndexBuffer: () => ({ byteLength: 512, delete() {} }),
        createMatrixBuffer: () => ({ byteLength: 64, delete() {} }),
        createInterleavedBuffer: () => ({ byteLength: 128, delete() {} }),
        createUniformBuffer: () => ({ byteLength: 32, delete() {} }),
        createFramebuffer: () => {
            const fb: any = {
                colorTarget(_unit: number, target: unknown) {
                    tracker.reclassify(target, "fb");
                    return fb;
                },
                depthTarget(target: unknown) {
                    tracker.reclassify(target, "fb");
                    return fb;
                },
                delete() {},
            };
            return fb;
        },
    };
    instrumentPicoApp(app, tracker);
    instrumentPicoApp(app, tracker); // idempotent
    const tex = app.createTexture2D();
    assert.ok(tracker.isTracked(tex));
    const rb = app.createRenderbuffer(64, 32, 0, 2);
    assert.ok(tracker.isTracked(rb));
    app.createVertexBuffer();
    app.createIndexBuffer();
    app.createMatrixBuffer();
    app.createInterleavedBuffer();
    app.createUniformBuffer();
    app.createFramebuffer().colorTarget(0, rb).depthTarget(tex);
    const snapshot = tracker.snapshot();
    assert.equal(snapshot.framebufferCount, 2); // color renderbuffer + depth texture reclassified
    assert.equal(snapshot.textureCount, 1); // arrayTexture; the app texture became a depth attachment
    assert.ok(snapshot.framebufferBytes > 0);
    assert.equal(snapshot.bufferBytes, 1024 + 512 + 64 + 128 + 32);
});

test("webgpu texture descriptor estimates cover array layers, mips and samples", () => {
    assert.equal(
        estimateGpuTextureBytes({
            size: [64, 64, 4],
            format: "rgba8unorm",
        } as GPUTextureDescriptor),
        64 * 64 * 4 * 4,
    );
    assert.equal(
        estimateGpuTextureBytes({
            size: [64, 64],
            format: "rgba16float",
            mipLevelCount: 2,
            sampleCount: 4,
        } as GPUTextureDescriptor),
        Math.ceil(64 * 64 * 8 * (4 / 3)) * 4,
    );

    const tracker = new GpuMemoryTracker();
    const fakeDevice: any = {
        createTexture(desc: GPUTextureDescriptor) {
            return { desc, destroy() {} };
        },
        createBuffer(desc: GPUBufferDescriptor) {
            return { desc, destroy() {} };
        },
    };
    const device = instrumentGpuDevice(fakeDevice as GPUDevice, tracker);
    const attachment = device.createTexture({
        size: [64, 64],
        format: "rgba8unorm",
        usage: 0x10,
    } as GPUTextureDescriptor);
    const tex = device.createTexture({
        size: [32, 32, 2],
        format: "rgba8unorm",
        usage: 0x4,
    } as GPUTextureDescriptor);
    const buffer = device.createBuffer({ size: 4096 } as GPUBufferDescriptor);
    let snapshot = tracker.snapshot();
    assert.equal(snapshot.framebufferBytes, 64 * 64 * 4);
    assert.equal(snapshot.textureBytes, 32 * 32 * 2 * 4);
    assert.equal(snapshot.bufferBytes, 4096);
    attachment.destroy();
    tex.destroy();
    buffer.destroy();
    snapshot = tracker.snapshot();
    assert.deepEqual(
        [snapshot.textureBytes, snapshot.framebufferBytes, snapshot.bufferBytes],
        [0, 0, 0],
    );
});
