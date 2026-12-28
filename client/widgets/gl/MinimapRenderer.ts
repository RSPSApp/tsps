/**
 * MinimapRenderer - WebGL-based minimap rendering
 *
 * Renders the minimap entirely on the GPU with:
 * - Ground, walls and scenery drawn at the selected zoom (minimapRaster.ts), then rotated once
 * - Sprite-mask clipping in fragment shader
 * - Batched sprite rendering for dots
 */
import { createProgram } from "./gl-utils";
import { MinimapRaster, type MinimapRasterMap } from "./minimapRaster";
import type { WebGLOsrsRenderer } from "../../render/WebGLOsrsRenderer";
import type { IndexedSprite } from "../../rs/sprite/IndexedSprite";

/** Floor and icon coordinates share the same scene bounds. */
export function getMinimapMaps(
    renderer: Pick<WebGLOsrsRenderer, "instanceActive" | "mapManager"> | undefined,
    tileX: number,
    tileY: number,
): Array<{ mapX: number; mapY: number; baseX: number; baseY: number; size: number }> {
    if (renderer?.instanceActive) {
        const map = renderer.mapManager.getMapForWorldTile(tileX, tileY);
        return map ? [{
            mapX: map.mapX, mapY: map.mapY,
            baseX: map.getRenderBaseTileX(), baseY: map.getRenderBaseTileY(),
            size: map.getLocalTileSpan(),
        }] : [];
    }
    const maps = [];
    for (let x = (tileX >> 6) - 1; x <= (tileX >> 6) + 1; x++) {
        for (let y = (tileY >> 6) - 1; y <= (tileY >> 6) + 1; y++) {
            maps.push({ mapX: x, mapY: y, baseX: x * 64, baseY: y * 64, size: 64 });
        }
    }
    return maps;
}

// Fragment shader for the ground, walls and scenery. The picture is north-up at the selected
// zoom; each mask pixel looks up the one picture pixel it turns to, in the client's 16.16 fixed
// point, so nothing is filtered, skipped or drawn twice.
const FS_SURFACE = `#version 300 es
precision highp float;
precision highp int;

in vec2 vUV;                          // Position in the mask

uniform highp sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform vec2 uMaskSize;               // Mask size in its own pixels
uniform ivec2 uRotation;              // cos, sin * 65536

out vec4 fragColor;

void main() {
    if (texture(uMaskTexture, vUV).a > 0.5) {
        discard;
    }
    ivec2 d = ivec2(floor(vUV * uMaskSize)) - (ivec2(uMaskSize) >> 1);
    int side = textureSize(uTexture, 0).x;
    ivec2 p = ivec2(d.x * uRotation.x + d.y * uRotation.y,
                    d.y * uRotation.x - d.x * uRotation.y);
    p = (p >> 16) + (side >> 1);
    if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, ivec2(side)))) {
        discard;
    }
    fragColor = texelFetch(uTexture, p, 0);
}`;

// Vertex shader for unrotated elements (flag, player marker)
// These stay upright regardless of map rotation
const VS_OVERLAY = `#version 300 es
precision highp float;

layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUV;

uniform mat4 uProj;

out vec2 vUV;
out vec2 vScreenPos;

void main() {
    vUV = aUV;
    vScreenPos = aPos;
    gl_Position = uProj * vec4(aPos, 0.0, 1.0);
}`;

// Fragment shader for overlay (with circular clipping)
const FS_OVERLAY = `#version 300 es
precision highp float;

in vec2 vUV;
in vec2 vScreenPos;

uniform sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uAlpha;
uniform vec4 uMaskBounds;
uniform int uUseMask;

out vec4 fragColor;

void main() {
    if (uUseMask != 0) {
        vec2 maskUV = (vScreenPos - uMaskBounds.xy) / uMaskBounds.zw;
        if (maskUV.x < 0.0 || maskUV.x > 1.0 || maskUV.y < 0.0 || maskUV.y > 1.0) {
            discard;
        }
        vec4 mask = texture(uMaskTexture, maskUV);
        if (mask.a > 0.5) {
            discard;
        }
    } else {
        float dist = length(vScreenPos - uCenter);
        if (dist > uRadius) {
            discard;
        }
    }

    vec4 color = texture(uTexture, vUV);
    color.a *= uAlpha;
    fragColor = color;
}`;

// Solid color shader for player marker
const VS_SOLID = `#version 300 es
precision highp float;

layout(location=0) in vec2 aPos;

uniform mat4 uProj;

out vec2 vScreenPos;

void main() {
    vScreenPos = aPos;
    gl_Position = uProj * vec4(aPos, 0.0, 1.0);
}`;

const FS_SOLID = `#version 300 es
precision highp float;

in vec2 vScreenPos;

uniform vec4 uColor;
uniform vec2 uCenter;
uniform float uRadius;
uniform sampler2D uMaskTexture;
uniform vec4 uMaskBounds;
uniform int uUseMask;

out vec4 fragColor;

void main() {
    if (uUseMask != 0) {
        vec2 maskUV = (vScreenPos - uMaskBounds.xy) / uMaskBounds.zw;
        if (maskUV.x < 0.0 || maskUV.x > 1.0 || maskUV.y < 0.0 || maskUV.y > 1.0) {
            discard;
        }
        vec4 mask = texture(uMaskTexture, maskUV);
        if (mask.a > 0.5) {
            discard;
        }
    } else {
        float dist = length(vScreenPos - uCenter);
        if (dist > uRadius) {
            discard;
        }
    }
    fragColor = uColor;
}`;

export interface MinimapTexture {
    tex: WebGLTexture;
    w: number;
    h: number;
}

export interface MinimapRenderMask {
    tex: WebGLTexture;
    x: number;
    y: number;
    width: number;
    height: number;
    /** The mask sprite's own size. The interface scale is not in it. */
    spriteWidth: number;
    spriteHeight: number;
    /** Screen pixels per interface pixel. */
    scale: number;
}

/** Quad corner UVs for drawOverlay, in its vertex order. */
const OVERLAY_CORNERS = [0, 0, 1, 0, 1, 1, 0, 1] as const;

interface DotInstance {
    x: number; // Position relative to player (in pixels, pre-rotation)
    y: number;
    tex: MinimapTexture;
    scale: number;
}

export class MinimapRenderer {
    private gl: WebGL2RenderingContext;
    private proj: Float32Array;

    // Shader programs
    private progSurface!: WebGLProgram;
    private progOverlay!: WebGLProgram;
    private progSolid!: WebGLProgram;

    // Uniform locations - Surface
    private uProj_sf!: WebGLUniformLocation;
    private uTexture_sf!: WebGLUniformLocation;
    private uMaskTexture_sf!: WebGLUniformLocation;
    private uMaskSize_sf!: WebGLUniformLocation;
    private uRotation_sf!: WebGLUniformLocation;

    // Uniform locations - Overlay
    private uProj_ov!: WebGLUniformLocation;
    private uCenter_ov!: WebGLUniformLocation;
    private uRadius_ov!: WebGLUniformLocation;
    private uTexture_ov!: WebGLUniformLocation;
    private uAlpha_ov!: WebGLUniformLocation;
    private uMaskTexture_ov!: WebGLUniformLocation;
    private uMaskBounds_ov!: WebGLUniformLocation;
    private uUseMask_ov!: WebGLUniformLocation;

    // Uniform locations - Solid
    private uProj_solid!: WebGLUniformLocation;
    private uCenter_solid!: WebGLUniformLocation;
    private uRadius_solid!: WebGLUniformLocation;
    private uColor_solid!: WebGLUniformLocation;
    private uMaskTexture_solid!: WebGLUniformLocation;
    private uMaskBounds_solid!: WebGLUniformLocation;
    private uUseMask_solid!: WebGLUniformLocation;

    // Buffers
    private vbo!: WebGLBuffer;
    private ibo!: WebGLBuffer;
    private vao!: WebGLVertexArrayObject;

    // Batching for dots
    private dotBuffer = new Float32Array(256 * 6 * 4);
    private dotInstances: DotInstance[] = [];
    /** Reused 4-vert × 4-float quad; avoids per-draw Float32Array allocs on every overlay. */
    private quadVerts = new Float32Array(16);
    /** Textures whose NEAREST/CLAMP sampling has been set. */
    private readonly nearestTextures = new WeakSet<WebGLTexture>();
    /**
     * Programs whose per-frame uniforms (projection, centre, rotation, zoom, radius, mask
     * bounds) are set since begin(). Uniforms belong to the program and only this class uses
     * these programs, so they hold until the next begin().
     */
    private readonly preparedPrograms = new Set<WebGLProgram>();

    // Current state
    private centerX = 0;
    private centerY = 0;
    private radius = 76;
    private sin = 0;
    private cos = 1;
    private zoom = 1;
    private mask: MinimapRenderMask | null = null;
    /** cos and sin of the client's 14-bit yaw, * 65536. */
    private cos16 = 65536;
    private sin16 = 0;

    // Ground, walls and scenery
    private readonly raster = new MinimapRaster();
    private surfaceTexture: WebGLTexture | null = null;
    private surfaceSide = 0;

    constructor(gl: WebGL2RenderingContext, proj: Float32Array) {
        this.gl = gl;
        this.proj = proj;
        this.init();
    }

    private init() {
        const gl = this.gl;

        // Create programs
        this.progSurface = createProgram(gl, VS_OVERLAY, FS_SURFACE);
        this.progOverlay = createProgram(gl, VS_OVERLAY, FS_OVERLAY);
        this.progSolid = createProgram(gl, VS_SOLID, FS_SOLID);

        // Get uniform locations - Surface
        this.uProj_sf = gl.getUniformLocation(this.progSurface, "uProj")!;
        this.uTexture_sf = gl.getUniformLocation(this.progSurface, "uTexture")!;
        this.uMaskTexture_sf = gl.getUniformLocation(this.progSurface, "uMaskTexture")!;
        this.uMaskSize_sf = gl.getUniformLocation(this.progSurface, "uMaskSize")!;
        this.uRotation_sf = gl.getUniformLocation(this.progSurface, "uRotation")!;

        // Get uniform locations - Overlay
        this.uProj_ov = gl.getUniformLocation(this.progOverlay, "uProj")!;
        this.uCenter_ov = gl.getUniformLocation(this.progOverlay, "uCenter")!;
        this.uRadius_ov = gl.getUniformLocation(this.progOverlay, "uRadius")!;
        this.uTexture_ov = gl.getUniformLocation(this.progOverlay, "uTexture")!;
        this.uAlpha_ov = gl.getUniformLocation(this.progOverlay, "uAlpha")!;
        this.uMaskTexture_ov = gl.getUniformLocation(this.progOverlay, "uMaskTexture")!;
        this.uMaskBounds_ov = gl.getUniformLocation(this.progOverlay, "uMaskBounds")!;
        this.uUseMask_ov = gl.getUniformLocation(this.progOverlay, "uUseMask")!;

        // Get uniform locations - Solid
        this.uProj_solid = gl.getUniformLocation(this.progSolid, "uProj")!;
        this.uCenter_solid = gl.getUniformLocation(this.progSolid, "uCenter")!;
        this.uRadius_solid = gl.getUniformLocation(this.progSolid, "uRadius")!;
        this.uColor_solid = gl.getUniformLocation(this.progSolid, "uColor")!;
        this.uMaskTexture_solid = gl.getUniformLocation(this.progSolid, "uMaskTexture")!;
        this.uMaskBounds_solid = gl.getUniformLocation(this.progSolid, "uMaskBounds")!;
        this.uUseMask_solid = gl.getUniformLocation(this.progSolid, "uUseMask")!;

        // Create buffers
        this.vbo = gl.createBuffer()!;
        this.ibo = gl.createBuffer()!;

        // Index buffer for quad
        const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

        // VAO setup
        this.vao = gl.createVertexArray()!;
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        // aPos (location=0): 2 floats
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
        // aUV (location=1): 2 floats
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
        gl.bindVertexArray(null);
    }

    private bindNearestTexture(tex: WebGLTexture): void {
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        // Sampling state belongs to the texture: set it once, not on every draw. Nothing else
        // sets these textures' filters back, so this leaves the same state as before.
        if (this.nearestTextures.has(tex)) return;
        this.nearestTextures.add(tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    private bindMask(
        uUseMask: WebGLUniformLocation,
        uMaskTexture: WebGLUniformLocation,
        uMaskBounds: WebGLUniformLocation,
        setUniforms: boolean = true,
    ): void {
        const gl = this.gl;
        const mask = this.mask;
        if (setUniforms) gl.uniform1i(uUseMask, mask ? 1 : 0);
        if (!mask) return;
        gl.activeTexture(gl.TEXTURE1);
        this.bindNearestTexture(mask.tex);
        if (!setUniforms) return;
        gl.uniform1i(uMaskTexture, 1);
        gl.uniform4f(uMaskBounds, mask.x, mask.y, mask.width, mask.height);
    }

    /**
     * Update projection matrix (call when screen resizes)
     */
    updateProj(proj: Float32Array) {
        this.proj = proj;
    }

    /**
     * Begin rendering a frame - set up minimap parameters
     */
    begin(
        centerX: number,
        centerY: number,
        radius: number,
        cameraYaw: number,
        zoom: number,
        mask: MinimapRenderMask | null = null,
    ) {
        this.centerX = centerX;
        this.centerY = centerY;
        this.radius = radius;
        this.zoom = zoom;
        this.mask = mask;

        // OSRS: angle / 326.11 = radians, negative for minimap rotation
        const radians = -cameraYaw / 326.11;
        this.sin = Math.sin(radians);
        this.cos = Math.cos(radians);
        const yaw = ((Math.round((radians * 8192) / Math.PI) & 16383) * Math.PI) / 8192;
        this.sin16 = Math.trunc(Math.sin(yaw) * 65536);
        this.cos16 = Math.trunc(Math.cos(yaw) * 65536);

        this.dotInstances.length = 0;
        this.preparedPrograms.clear();
    }

    /**
     * Makes `program` current; the first time since begin() also sets its frame uniforms.
     * The mask texture is bound every time: other GL code may have used texture unit 1.
     */
    private useMinimapProgram(program: WebGLProgram): void {
        const gl = this.gl;
        gl.useProgram(program);
        const first = !this.preparedPrograms.has(program);
        if (first) this.preparedPrograms.add(program);
        if (program === this.progOverlay) {
            if (first) {
                gl.uniformMatrix4fv(this.uProj_ov, false, this.proj);
                gl.uniform2f(this.uCenter_ov, this.centerX, this.centerY);
                gl.uniform1f(this.uRadius_ov, this.radius);
                gl.uniform1f(this.uAlpha_ov, 1.0);
            }
            this.bindMask(this.uUseMask_ov, this.uMaskTexture_ov, this.uMaskBounds_ov, first);
            gl.uniform1i(this.uTexture_ov, 0);
        } else {
            if (first) {
                gl.uniformMatrix4fv(this.uProj_solid, false, this.proj);
                gl.uniform2f(this.uCenter_solid, this.centerX, this.centerY);
                gl.uniform1f(this.uRadius_solid, this.radius);
            }
            this.bindMask(this.uUseMask_solid, this.uMaskTexture_solid, this.uMaskBounds_solid, first);
        }
    }

    /**
     * Draw the ground, walls and scenery of the loaded maps. Draws nothing without a mask or maps.
     * @param fineX World position at the minimap's centre, in 1/128 tiles
     * @param pixelsPerTile The minimap zoom, without the interface scale
     */
    drawFloors(
        maps: readonly MinimapRasterMap[],
        mapScenes: readonly (IndexedSprite | undefined)[] | undefined,
        fineX: number,
        fineY: number,
        pixelsPerTile: number,
    ) {
        const { gl, mask, raster } = this;
        if (!mask || maps.length === 0) return;
        const changed = raster.update(maps, mapScenes, {
            fineX,
            fineY,
            zoom: pixelsPerTile,
            maskWidth: mask.spriteWidth,
            maskHeight: mask.spriteHeight,
        });

        gl.useProgram(this.progSurface);
        gl.uniformMatrix4fv(this.uProj_sf, false, this.proj);
        gl.uniform2f(this.uMaskSize_sf, mask.spriteWidth, mask.spriteHeight);
        gl.uniform2i(this.uRotation_sf, this.cos16, this.sin16);
        gl.uniform1i(this.uTexture_sf, 0);
        gl.uniform1i(this.uMaskTexture_sf, 1);
        gl.activeTexture(gl.TEXTURE1);
        this.bindNearestTexture(mask.tex);
        gl.activeTexture(gl.TEXTURE0);
        const resized = this.surfaceSide !== raster.side;
        if (resized) {
            if (this.surfaceTexture) gl.deleteTexture(this.surfaceTexture);
            this.surfaceTexture = gl.createTexture()!;
            this.surfaceSide = raster.side;
        }
        this.bindNearestTexture(this.surfaceTexture!);
        if (resized || changed) {
            // Other uploads leave these set, and they would flip or alter the picture.
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, raster.side, raster.side, 0,
                gl.RGBA, gl.UNSIGNED_BYTE, raster.bytes);
        }
        this.drawQuad(mask.x, mask.y, mask.x + mask.width, mask.y + mask.height);
    }

    /** Draw a rectangle covering the whole texture with the current program. */
    private drawQuad(x0: number, y0: number, x1: number, y1: number) {
        const gl = this.gl;
        const corners = OVERLAY_CORNERS;
        for (let i = 0; i < 4; i++) {
            const u = corners[i * 2];
            const v = corners[i * 2 + 1];
            this.quadVerts[i * 4] = u ? x1 : x0;
            this.quadVerts[i * 4 + 1] = v ? y1 : y0;
            this.quadVerts[i * 4 + 2] = u;
            this.quadVerts[i * 4 + 3] = v;
        }
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.quadVerts, gl.DYNAMIC_DRAW);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    /**
     * Draw a map icon, upright, where the live client puts it: whole interface pixels from the
     * minimap's centre. Between pixels, nearest sampling would drop and double rows of the icon.
     * @param fineX Icon position relative to the minimap's centre, in 1/128 tiles, east and north
     */
    drawIcon(tex: MinimapTexture, fineX: number, fineY: number, pixelsPerTile: number) {
        const mask = this.mask;
        if (!mask) return;
        const dx = Math.trunc((fineX * pixelsPerTile) / 128);
        const dy = Math.trunc((fineY * pixelsPerTile) / 128);
        if (dx * dx + dy * dy > 6400) return;
        const { cos16, sin16 } = this;
        const x = (mask.spriteWidth >> 1) + ((dy * sin16 + dx * cos16) >> 16) - (tex.w >> 1);
        const y = (mask.spriteHeight >> 1) - ((dy * cos16 - dx * sin16) >> 16) - (tex.h >> 1);
        const left = mask.x + Math.round(x * mask.scale);
        const top = mask.y + Math.round(y * mask.scale);

        this.useMinimapProgram(this.progOverlay);
        this.gl.activeTexture(this.gl.TEXTURE0);
        this.bindNearestTexture(tex.tex);
        this.drawQuad(left, top, left + tex.w * mask.scale, top + tex.h * mask.scale);
    }

    /**
     * Queue a dot sprite for batched drawing
     */
    queueDot(tex: MinimapTexture, relX: number, relY: number, scale: number = 1) {
        this.dotInstances.push({ x: relX, y: relY, tex, scale });
    }

    /**
     * Flush all queued dots - draws them batched by texture
     */
    flushDots() {
        if (this.dotInstances.length === 0) return;

        const gl = this.gl;

        this.useMinimapProgram(this.progOverlay);

        gl.bindVertexArray(this.vao);

        // Group dots by texture for batching
        const byTex = new Map<WebGLTexture, DotInstance[]>();
        for (const dot of this.dotInstances) {
            const arr = byTex.get(dot.tex.tex);
            if (arr) {
                arr.push(dot);
            } else {
                byTex.set(dot.tex.tex, [dot]);
            }
        }

        // Draw each texture batch
        for (const [texId, dots] of byTex) {
            gl.activeTexture(gl.TEXTURE0);
            this.bindNearestTexture(texId);

            const floatCount = dots.length * 6 * 4;
            if (floatCount > this.dotBuffer.length) {
                this.dotBuffer = new Float32Array(Math.max(floatCount, this.dotBuffer.length * 2));
            }
            const verts = this.dotBuffer;
            let offset = 0;
            for (const dot of dots) {
                const screen = this.relativeToScreen(dot.x, dot.y);
                const spriteW = dot.tex.w * dot.scale;
                const spriteH = dot.tex.h * dot.scale;
                const halfW = spriteW / 2;
                const halfH = spriteH / 2;
                const x0 = screen.x - halfW;
                const y0 = screen.y - halfH;
                const x1 = screen.x + halfW;
                const y1 = screen.y + halfH;

                verts[offset++] = x0;
                verts[offset++] = y0;
                verts[offset++] = 0;
                verts[offset++] = 0;
                verts[offset++] = x1;
                verts[offset++] = y0;
                verts[offset++] = 1;
                verts[offset++] = 0;
                verts[offset++] = x1;
                verts[offset++] = y1;
                verts[offset++] = 1;
                verts[offset++] = 1;
                verts[offset++] = x0;
                verts[offset++] = y0;
                verts[offset++] = 0;
                verts[offset++] = 0;
                verts[offset++] = x1;
                verts[offset++] = y1;
                verts[offset++] = 1;
                verts[offset++] = 1;
                verts[offset++] = x0;
                verts[offset++] = y1;
                verts[offset++] = 0;
                verts[offset++] = 1;
            }
            gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
            gl.bufferData(gl.ARRAY_BUFFER, verts.subarray(0, floatCount), gl.DYNAMIC_DRAW);
            gl.drawArrays(gl.TRIANGLES, 0, dots.length * 6);
        }

        this.dotInstances.length = 0;
    }

    /**
     * Draw an overlay element (upright unless `angle` is given)
     * Position is given in rotated minimap coordinates; pivot is in scaled sprite pixels
     */
    drawOverlay(
        tex: MinimapTexture,
        screenX: number,
        screenY: number,
        width?: number,
        height?: number,
        angle = 0,
        pivotX?: number,
        pivotY?: number,
    ) {
        const gl = this.gl;
        const w = width ?? tex.w;
        const h = height ?? tex.h;

        this.useMinimapProgram(this.progOverlay);
        gl.activeTexture(gl.TEXTURE0);
        this.bindNearestTexture(tex.tex);

        // Sprite pixel (pivotX, pivotY) lands on the pivot point; corners are
        // rotated clockwise (screen y-down) by `angle` around it.
        const px = pivotX ?? w / 2;
        const py = pivotY ?? h / 2;
        const sin = Math.sin(angle);
        const cos = Math.cos(angle);
        const verts = this.quadVerts;
        const corners = OVERLAY_CORNERS;
        for (let i = 0; i < 4; i++) {
            const u = corners[i * 2];
            const v = corners[i * 2 + 1];
            const ox = u * w - px;
            const oy = v * h - py;
            verts[i * 4] = screenX + ox * cos - oy * sin;
            verts[i * 4 + 1] = screenY + ox * sin + oy * cos;
            verts[i * 4 + 2] = u;
            verts[i * 4 + 3] = v;
        }

        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    /**
     * Draw a solid colored rectangle (for player marker)
     */
    drawSolidRect(
        screenX: number,
        screenY: number,
        width: number,
        height: number,
        color: [number, number, number, number],
    ) {
        const gl = this.gl;

        this.useMinimapProgram(this.progSolid);
        gl.uniform4fv(this.uColor_solid, color);

        const x0 = screenX - width / 2;
        const y0 = screenY - height / 2;
        const x1 = screenX + width / 2;
        const y1 = screenY + height / 2;

        // For solid shader, we only need position (no UV)
        // But VAO expects 16 bytes stride, so pad with zeros
        const verts = this.quadVerts;
        verts[0] = x0;
        verts[1] = y0;
        verts[2] = 0;
        verts[3] = 0;
        verts[4] = x1;
        verts[5] = y0;
        verts[6] = 0;
        verts[7] = 0;
        verts[8] = x1;
        verts[9] = y1;
        verts[10] = 0;
        verts[11] = 0;
        verts[12] = x0;
        verts[13] = y1;
        verts[14] = 0;
        verts[15] = 0;

        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    /**
     * Transform a relative position to screen position (applying rotation and zoom)
     * Used for positioning overlay elements like the flag
     */
    relativeToScreen(relX: number, relY: number): { x: number; y: number } {
        // Apply rotation
        const rotX = relX * this.cos - relY * this.sin;
        const rotY = relX * this.sin + relY * this.cos;

        // Apply zoom and translate to screen
        return {
            x: this.centerX + rotX * this.zoom,
            y: this.centerY + rotY * this.zoom,
        };
    }

    /**
     * Get current minimap center
     */
    getCenter(): { x: number; y: number } {
        return { x: this.centerX, y: this.centerY };
    }

    /**
     * Get current minimap radius
     */
    getRadius(): number {
        return this.radius;
    }
}
