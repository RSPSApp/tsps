import { MODEL_VERTEX_FLOATS, type ModelTexture, type ModelTriangles } from "../../ui/model/ModelTriangles";
import { createProgram } from "./gl-utils";

// The picture's top row is the texture's first, as in an uploaded canvas. A textured triangle is
// interpolated in perspective (w is its depth); a plain one's colours flat on the screen, as the
// software fill's are.
const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;
layout(location=2) in vec2 aUV;
uniform vec2 uSize;
uniform bool uTextured;
out vec4 vColor;
out vec2 vUV;
void main() {
    vColor = aColor;
    vUV = aUV;
    float w = uTextured ? aPos.z : 1.0;
    gl_Position = vec4((aPos.xy / uSize * 2.0 - 1.0) * w, 0.0, w);
}`;

// Premultiplied, like the uploaded pictures.
const FRAGMENT = `#version 300 es
precision highp float;
in vec4 vColor;
in vec2 vUV;
uniform bool uTextured;
uniform sampler2D uTexture;
out vec4 o;
void main() {
    vec3 color = vColor.rgb;
    if (uTextured) {
        vec4 texel = texture(uTexture, vUV);
        if (texel.a == 0.0) discard;
        color = texel.rgb * 255.0 * clamp(vColor.r, 0.0, 126.0) / 126.0;
    }
    // Whole colour steps, rounded down as the software fill does.
    o = vec4(floor(color + 0.01) / 255.0 * vColor.a, vColor.a);
}`;

/** Fills an interface model's triangles, in their order, into a texture. */
export class ModelTriangleRenderer {
    private readonly program: WebGLProgram;
    private readonly vao: WebGLVertexArrayObject;
    private readonly buffer: WebGLBuffer;
    private readonly framebuffer: WebGLFramebuffer;
    private readonly uSize: WebGLUniformLocation | null;
    private readonly uTextured: WebGLUniformLocation | null;
    /** The model textures in use, by their pixels: a new brightness makes new ones. */
    private readonly textures = new WeakMap<Int32Array, WebGLTexture>();

    constructor(private readonly gl: WebGL2RenderingContext) {
        this.program = createProgram(gl, VERTEX, FRAGMENT);
        this.uSize = gl.getUniformLocation(this.program, "uSize");
        this.uTextured = gl.getUniformLocation(this.program, "uTextured");
        this.framebuffer = gl.createFramebuffer()!;
        this.buffer = gl.createBuffer()!;
        this.vao = gl.createVertexArray()!;
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        for (const [location, size, offset] of [[0, 3, 0], [1, 4, 3], [2, 2, 7]]) {
            gl.enableVertexAttribArray(location);
            gl.vertexAttribPointer(location, size, gl.FLOAT, false, MODEL_VERTEX_FLOATS * 4, offset * 4);
        }
        gl.bindVertexArray(null);
    }

    /**
     * Draws `triangles` into `target`, sized to them, and gives the screen (`screenWidth` by
     * `screenHeight`) its state back. False when this GPU cannot draw into it.
     */
    render(
        target: { tex: WebGLTexture; w: number; h: number },
        triangles: ModelTriangles,
        screenWidth: number,
        screenHeight: number,
    ): boolean {
        const gl = this.gl;
        const { width, height } = triangles;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, target.tex);
        if (target.w !== width || target.h !== height) {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        // Not sampled while it is drawn into.
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.tex, 0);
        // Asked only for a new size: the answer waits for the GPU.
        const resized = target.w !== width || target.h !== height;
        const complete = !resized || gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        const scissor = gl.isEnabled(gl.SCISSOR_TEST);
        if (complete) {
            target.w = width;
            target.h = height;
            gl.disable(gl.SCISSOR_TEST);
            gl.viewport(0, 0, width, height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            this.draw(triangles);
            gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.viewport(0, 0, screenWidth, screenHeight);
            if (scissor) gl.enable(gl.SCISSOR_TEST);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return complete;
    }

    private draw(triangles: ModelTriangles): void {
        const gl = this.gl;
        if (triangles.vertexCount === 0) return;
        gl.useProgram(this.program);
        gl.uniform2f(this.uSize, triangles.width, triangles.height);
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.bufferData(
            gl.ARRAY_BUFFER,
            triangles.data.subarray(0, triangles.vertexCount * MODEL_VERTEX_FLOATS),
            gl.DYNAMIC_DRAW,
        );
        for (const { texture, first, count } of triangles.runs) {
            gl.uniform1i(this.uTextured, texture ? 1 : 0);
            if (texture) gl.bindTexture(gl.TEXTURE_2D, this.modelTexture(texture));
            gl.drawArrays(gl.TRIANGLES, first, count);
        }
    }

    private modelTexture({ size, pixels }: ModelTexture): WebGLTexture {
        const known = this.textures.get(pixels);
        if (known) return known;
        const gl = this.gl;
        const rgba = new Uint8Array(size * size * 4);
        for (let i = 0; i < size * size; i++) {
            const argb = pixels[i];
            rgba[i * 4] = (argb >> 16) & 255;
            rgba[i * 4 + 1] = (argb >> 8) & 255;
            rgba[i * 4 + 2] = argb & 255;
            // Texels are drawn whole or not at all.
            rgba[i * 4 + 3] = argb >>> 24 ? 255 : 0;
        }
        const texture = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        this.textures.set(pixels, texture);
        return texture;
    }
}
