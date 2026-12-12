import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import type { WebGPUSceneExtension, WgslSceneSlots } from "../render/webgpu/sceneExtension";
import { ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE, actorMaterialOffset, ACTOR_NATIVE_NORMAL_OFFSET, ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET } from "../render/buffer/ActorNormals";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { scenePipelinesCompiled, withSampleCount } from "../render/webgpu/multisample";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
(globalThis as any).self = globalThis;
const { ClientPluginManager } = require("../game/plugins/ClientPluginManager");
const { WorldResources } = require("../render/webgpu/WorldResources");
const { WebGPUActors } = require("../render/webgpu/actors/WebGPUActors");

test("WebGPU switches complete world and actor providers without rebuilding or combining draws", async (t) => {
    // The GPU boundary records pipeline layouts and bindings. This catches selecting a new
    // shader with the previous provider's group(1), even when their bindings use the same ids.
    t.mock.method(console, "log", () => {});
    const descriptors: GPURenderPipelineDescriptor[] = [];
    const device = {
        limits: { maxTextureArrayLayers: 2048 },
        createBuffer: () => ({ destroy() {} }),
        createTexture: () => ({ createView: () => ({}), destroy() {} }),
        createBindGroupLayout: (descriptor: unknown) => ({ descriptor }),
        createBindGroup: (descriptor: unknown) => ({ descriptor }),
        createSampler: () => ({}),
        createPipelineLayout: (descriptor: unknown) => ({ descriptor }),
        createShaderModule: (descriptor: unknown) => ({ descriptor }),
        createRenderPipeline(descriptor: GPURenderPipelineDescriptor) {
            descriptors.push(descriptor);
            return { label: descriptor.label, descriptor };
        },
        async createRenderPipelineAsync(descriptor: GPURenderPipelineDescriptor) {
            return this.createRenderPipeline(descriptor);
        },
        queue: { writeTexture() {}, writeBuffer() {} },
    };
    const enabled = [false, false];
    const disposed = [0, 0];
    const factories = [0, 0];
    const bindingsChanged = [false, false];
    const slots: WgslSceneSlots = {
        materialAttribute: true, declarations: "", varyings: "", vertex: "", textureSample: "textureColor = vec4<f32>(1.0);",
        animateTexture: "true", palette: "", shade: "",
    };
    const extensions = enabled.map((_, index): WebGPUSceneExtension => ({
        ...(index === 0 ? { transparentWorldDepthWrite: false } : {}),
        shaders: {
            world: { ...slots, floorWater: "false" }, actor: slots,
            ...(index === 0 ? { depth: () => "fn sceneDepthPosition(viewPos: vec4<f32>) -> vec4<f32> { return viewPos; }" } : {}),
        },
        layoutEntries: [{ binding: 6, visibility: 3, buffer: { type: "uniform" } }],
        bindGroupEntries: [{ binding: 6, resource: { buffer: {} as GPUBuffer } }],
        sceneColorFormat: "rgba16float",
        isActive: () => enabled[index],
        updateBindings: () => bindingsChanged[index],
        dispose: () => { disposed[index]++; },
    }));
    const manager = new ClientPluginManager();
    extensions.forEach((extension, index) => manager.add({
        createWebGPUSceneExtension() { factories[index]++; return extension; },
    }));
    const client = {
        clientPlugins: manager,
        loadedCache: { pluginCaches: new Map<string, { identity: string }>() },
        npcEcs: { mutationListeners: new Set() },
        workerPool: { preloadWorldTextures: async () => new Map() },
    };
    const world = await WorldResources.create(device, client, "rgba8unorm");
    const actors = new WebGPUActors({ world, device, osrsClient: client, format: "rgba8unorm" });
    try {
        await actors.init();
        await scenePipelinesCompiled();
        const actorPipelines = descriptors.filter(descriptor => descriptor.label?.startsWith("webgpu actor "));
        assert.ok(actorPipelines.length > 0);
        for (const descriptor of actorPipelines) {
            const vertices = Array.from(descriptor.vertex.buffers!)[0]!;
            assert.equal(vertices.arrayStride, ACTOR_VERTEX_STRIDE, descriptor.label);
            const attributes = Array.from(vertices.attributes);
            assert.ok(!attributes.some(attribute => attribute.shaderLocation === 4 || attribute.shaderLocation === 5));
            if (!descriptor.label?.includes(" base")) {
                assert.ok(attributes.some(attribute => attribute.shaderLocation === 7 && attribute.offset === actorMaterialOffset(ACTOR_VERTEX_STRIDE)));
            }
        }
        assert.deepEqual(factories, [1, 1], "disabled providers must both be retained for later enablement");
        const worldColor = (alpha = false) => world.mapPipeline(VertexBuffer.STRIDE, alpha);
        const worldDepth = () => world.mapPipeline(VertexBuffer.STRIDE, false, true);
        const baseWorld = worldColor();
        const mapPipelines = descriptors.filter(descriptor => descriptor.label?.startsWith("webgpu main"));
        assert.ok(mapPipelines.length > 0);
        assert.deepEqual(new Set(mapPipelines.map(pipeline => Array.from(pipeline.vertex.buffers!)[0]!.arrayStride)),
            new Set([VertexBuffer.STRIDE, VertexBuffer.HD_STRIDE]), "native layouts are deferred until a native cache is mounted");
        const baseActor = actors.pipelines.get("player")[0];
        actors.frameMaps.push({
            opaque: [{ pipeline: baseActor, geometry: { vertices: {}, indices: {}, labels: {}, indexCount: 3 }, entry: 0 }],
            alpha: [], uniforms: { bindGroupFor: () => ({}) },
        });
        let pipeline: any;
        let group: any;
        const draws: any[] = [];
        const pass = {
            setPipeline(value: unknown) { pipeline = value; },
            setBindGroup(index: number, value: unknown) { if (index === 1) group = value; },
            setVertexBuffer() {}, setIndexBuffer() {},
            drawIndexed() {
                if (world.extensionActive) assert.equal(pipeline.descriptor.layout.descriptor.bindGroupLayouts[1], group.descriptor.layout);
                draws.push(pipeline);
            },
        };
        world.selectExtension();
        assert.equal(world.extensionActive, false);
        actors.drawOpaque(pass);
        assert.equal(draws.pop(), withSampleCount(baseActor, 1));

        const checkProvider = (index: number, samples = 1) => {
            enabled[0] = index === 0;
            enabled[1] = index === 1;
            world.selectExtension(undefined, samples);
            const resource = world.extensionResources[index];
            assert.equal(world.extension, extensions[index]);
            assert.equal(world.extensionTextureBindGroup, resource.textureBindGroup);
            assert.equal(world.mapWorldTextureBindGroup, resource.textureBindGroup);
            assert.equal(worldDepth(), resource.depthPipelines ? withSampleCount(resource.depthPipelines[0], 1) : undefined);
            assert.equal(worldColor().descriptor.layout.descriptor.bindGroupLayouts[1], resource.texturesLayout);
            assert.equal(worldColor().descriptor.depthStencil.depthWriteEnabled, true);
            assert.equal(worldColor(true).descriptor.depthStencil.depthWriteEnabled, index !== 0,
                "only the provider opting out may disable translucent world depth writes");
            assert.equal(worldColor(true).descriptor.depthStencil.depthCompare, "less-equal");
            for (const handle of [...resource.punchPipelines, ...resource.depthPipelines ?? []]) {
                const pipeline = withSampleCount(handle, 1) as unknown as { descriptor: GPURenderPipelineDescriptor };
                assert.equal(pipeline.descriptor.depthStencil.depthWriteEnabled, true, "depth-only and floor-punch passes still update depth");
            }
            actors.drawOpaque(pass);
            assert.equal(draws.length, 1, "one provider draws each actor exactly once");
            const selected = draws.pop();
            assert.notEqual(selected, withSampleCount(baseActor, 1));
            assert.equal(selected.descriptor.multisample?.count ?? 1, samples);
            return selected;
        };
        const first = checkProvider(0);
        const colorGroup = world.mapWorldTextureBindGroup, depthGroup = world.depthTextureBindGroup;
        bindingsChanged[0] = true;
        const entries = [{ binding: 6, resource: { buffer: {} as GPUBuffer } }];
        extensions[0].bindGroupEntries = entries;
        extensions[0].depthBindGroupEntries = entries.slice();
        world.selectExtension();
        assert.notEqual(world.mapWorldTextureBindGroup, colorGroup);
        assert.notEqual(world.depthTextureBindGroup, depthGroup);
        assert.equal(world.mapWorldTextureBindGroup.descriptor.entries.at(-1), entries[0]);
        assert.equal(world.depthTextureBindGroup.descriptor.entries.at(-1), entries[0]);
        const refreshedGroup = world.mapWorldTextureBindGroup;
        bindingsChanged[0] = false;
        world.selectExtension();
        assert.equal(world.mapWorldTextureBindGroup, refreshedGroup);
        assert.equal(worldColor(), worldColor(), "repeated world draws reuse the selected pipeline");
        assert.equal(world.mapPipeline(VertexBuffer.HD_STRIDE, false).descriptor.vertex.buffers[0].arrayStride, VertexBuffer.HD_STRIDE);
        const nativeColor = world.mapPipeline(VertexBuffer.NATIVE_STRIDE, false);
        const nativeDepth = world.mapPipeline(VertexBuffer.NATIVE_STRIDE, false, true);
        assert.equal(nativeColor.descriptor.vertex.buffers[0].arrayStride, VertexBuffer.NATIVE_STRIDE);
        assert.equal(nativeDepth.descriptor.vertex.buffers[0].arrayStride, VertexBuffer.NATIVE_STRIDE);
        assert.equal(nativeColor.descriptor.layout.descriptor.bindGroupLayouts[1], world.extensionResources[0].texturesLayout);
        assert.equal(nativeDepth.descriptor.layout, nativeColor.descriptor.layout);
        const nativeBuilds = descriptors.length;
        assert.equal(world.mapPipeline(VertexBuffer.NATIVE_STRIDE, false), nativeColor);
        assert.equal(world.mapPipeline(VertexBuffer.NATIVE_STRIDE, false, true), nativeDepth);
        assert.equal(descriptors.length, nativeBuilds, "native pipelines are compiled once per provider when needed");
        const second = checkProvider(1);
        assert.notEqual(first, second, "the second provider must not reuse the first provider's shader");
        assert.equal(worldDepth(), undefined, "a provider without shadows cannot inherit another's depth passes");
        const player = actors.frameMaps[0].opaque[0];
        const { usesNpcPriorityPass } = require("../render/npc/NpcPriorityPass");
        for (const provider of [0, 1]) for (const samples of [1, 4]) {
            enabled[0] = provider === 0; enabled[1] = provider === 1;
            world.selectExtension(undefined, samples);
            actors.frameMaps[0].opaque[0] = { ...player, pipeline: actors.pipelines.get("npc")[0], priorityPass: usesNpcPriorityPass(5037) };
            actors.drawOpaque(pass);
            assert.equal(draws.length, 1, "ordinary opaque NPCs keep depth writes so their own body occludes flowers and capes");
            assert.equal(draws[0].descriptor.depthStencil.depthWriteEnabled, true);
            assert.equal(draws[0].descriptor.multisample?.count ?? 1, samples);
            draws.length = 0;
            actors.frameMaps[0].opaque[0] = { ...player, pipeline: actors.pipelines.get("npc")[0], priorityPass: usesNpcPriorityPass(6011) };
            actors.drawOpaque(pass);
            assert.equal(draws.length, 2, "the designated museum NPC retains its painter colour pass and depth update on each provider");
            assert.deepEqual(draws.map(draw => draw.descriptor.depthStencil.depthWriteEnabled), [false, true]);
            assert.ok(draws.every(draw => draw.descriptor.fragment.targets[0].format === "rgba16float"));
            assert.ok(draws.every(draw => (draw.descriptor.multisample?.count ?? 1) === samples));
            draws.length = 0;
        }
        actors.frameMaps[0].opaque[0] = player;
        assert.equal(checkProvider(0), first, "switching back reuses the compiled pipeline");
        checkProvider(1, 4);
        const builds = descriptors.length;
        checkProvider(1, 4);
        assert.equal(descriptors.length, builds, "unchanged frames reuse both world and actor MSAA pipelines");

        enabled.fill(false);
        world.selectExtension();
        assert.equal(worldColor(), baseWorld);
        assert.equal(worldColor(true).descriptor.depthStencil.depthWriteEnabled, true);
        assert.equal(world.mapWorldTextureBindGroup, world.worldTextureBindGroup);
        actors.drawOpaque(pass);
        assert.equal(draws.pop(), withSampleCount(baseActor, 1), "disabling the renderer returns actors to their base pipeline");

        client.loadedCache.pluginCaches.set("hdps", { identity: "test-pack" });
        const mounted = new WebGPUActors({ world, device, osrsClient: client, format: "rgba8unorm" });
        try {
            const previousBuilds = descriptors.length;
            await mounted.init();
            await scenePipelinesCompiled();
            const native = descriptors.slice(previousBuilds).filter(descriptor => descriptor.label?.endsWith(" native"));
            assert.ok(native.some(descriptor => descriptor.label?.includes("npc depth")));
            for (const descriptor of native) {
                const vertices = Array.from(descriptor.vertex.buffers!)[0]!;
                const attributes = Array.from(vertices.attributes);
                assert.equal(vertices.arrayStride, NATIVE_ACTOR_VERTEX_STRIDE);
                assert.ok(attributes.some(attribute => attribute.shaderLocation === 4 && attribute.offset === ACTOR_NATIVE_NORMAL_OFFSET));
                assert.ok(attributes.some(attribute => attribute.shaderLocation === 5 && attribute.offset === ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET));
                if (!descriptor.label?.includes(" base")) {
                    assert.ok(attributes.some(attribute => attribute.shaderLocation === 7 && attribute.offset === actorMaterialOffset(NATIVE_ACTOR_VERTEX_STRIDE)));
                }
            }
            const actorItems = [ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE].map((stride, entry) => ({
                pipeline: mounted.pipelineFor("npc", false, stride),
                geometry: { stride, vertices: {}, indices: {}, indexCount: 3, labels: {} }, entry,
            }));
            mounted.frameMaps.push({ opaque: actorItems, alpha: [],
                uniforms: { bindGroupFor: () => ({}), destroy() {} } });
            enabled[0] = true;
            world.selectExtension();
            mounted.drawOpaque(pass);
            assert.deepEqual(draws.map(draw => draw.descriptor.vertex.buffers[0].arrayStride), [24, 32]);
            draws.length = 0;
            pass.setBindGroup(1, world.extensionTextureBindGroup);
            mounted.drawDepth(pass);
            assert.deepEqual(draws.map(draw => draw.descriptor.vertex.buffers[0].arrayStride), [24, 32]);
        } finally { mounted.dispose(); }
    } finally {
        actors.dispose();
        world.destroy();
        world.destroy();
    }
    assert.deepEqual(disposed, [1, 1], "all providers release their resources exactly once");
});
