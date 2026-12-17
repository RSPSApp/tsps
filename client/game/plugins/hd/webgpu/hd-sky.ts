import { type Camera } from "../../../Camera";
import { SCENE_DEPTH_FORMAT, GPU_BUFFER_USAGE, GPU_SHADER_STAGE } from "../../../../render/webgpu/bindings";
import { HD_SKY_VECTORS, HD_SKY_FLOATS } from "../HdSky";
import { HD_SKY_WGSL } from "./hd-sky.wgsl";

export const HD_SKY_PASS_WGSL = HD_SKY_WGSL + `
struct SkyPassUniforms {
    sky: array<vec4<f32>, ${HD_SKY_VECTORS}>,
    view: mat4x4<f32>,
    projection: vec4<f32>,
};

@group(0) @binding(0) var<uniform> skyFrame: SkyPassUniforms;

struct SkyVertex {
    @builtin(position) position: vec4<f32>,
    @location(0) ray: vec3<f32>,
};

@vertex
fn vs_hdSky(@builtin(vertex_index) index: u32) -> SkyVertex {
    let triangle = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
    let ndc = triangle[index];
    let slope = (ndc + skyFrame.projection.zw) / skyFrame.projection.xy;
    let view = skyFrame.view;
    let axes = transpose(mat3x3<f32>(view[0].xyz, view[1].xyz, view[2].xyz));
    var out: SkyVertex;
    out.position = vec4<f32>(ndc, 1.0, 1.0);
    out.ray = axes * vec3<f32>(slope, -1.0);
    return out;
}

@fragment
fn fs_hdSky(input: SkyVertex) -> @location(0) vec4<f32> {
    return vec4<f32>(hdSkyColor(skyFrame.sky, normalize(input.ray), 1.0), 1.0);
}
`;

export class HdSkyPass {
    private readonly data = new Float32Array(HD_SKY_FLOATS + 20);
    private readonly buffer: GPUBuffer;
    private readonly shader: GPUShaderModule;
    private readonly layout: GPUPipelineLayout;
    private readonly group: GPUBindGroup;
    private readonly pipelines = new Map<number, GPURenderPipeline>();

    constructor(private readonly device: GPUDevice, private readonly format: GPUTextureFormat) {
        this.buffer = device.createBuffer({ label: "117 HD sky frame", size: this.data.byteLength,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST });
        const bindGroupLayout = device.createBindGroupLayout({ entries: [{ binding: 0,
            visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT, buffer: { type: "uniform" } }] });
        this.layout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
        this.group = device.createBindGroup({ layout: bindGroupLayout, entries: [{ binding: 0, resource: { buffer: this.buffer } }] });
        this.shader = device.createShaderModule({ label: "117 HD sky", code: HD_SKY_PASS_WGSL });
    }

    draw(pass: GPURenderPassEncoder, camera: Camera, sky: Float32Array, samples: number): void {
        let pipeline = this.pipelines.get(samples);
        if (!pipeline) {
            pipeline = this.device.createRenderPipeline({
                label: "117 HD sky",
                layout: this.layout,
                vertex: { module: this.shader, entryPoint: "vs_hdSky" },
                fragment: { module: this.shader, entryPoint: "fs_hdSky", targets: [{ format: this.format }] },
                depthStencil: { format: SCENE_DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
                multisample: { count: samples },
            });
            this.pipelines.set(samples, pipeline);
        }
        this.data.set(sky);
        this.data.set(camera.viewMatrix, HD_SKY_FLOATS);
        const projection = camera.projectionMatrix;
        this.data.set([projection[0], projection[5], projection[8], projection[9]], HD_SKY_FLOATS + 16);
        this.device.queue.writeBuffer(this.buffer, 0, this.data);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, this.group);
        pass.draw(3);
    }

    dispose(): void {
        this.buffer.destroy();
        this.pipelines.clear();
    }
}
