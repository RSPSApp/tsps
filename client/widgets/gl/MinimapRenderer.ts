/**
 * MinimapRenderer - WebGL-based minimap rendering
 *
 * Renders the minimap entirely on the GPU with:
 * - Ground, walls and scenery drawn at the selected zoom (minimapRaster.ts), then rotated once
 * - Sprite-mask clipping in fragment shader
 * - Batched sprite rendering for dots
 *
 * The turned pictures and marker placement are ported from Python_RS
 * (web/widgets/gl/MinimapRenderer.js), Copyright (c) 2026, MouldyToast. BSD 2-Clause; the licence
 * text is in minimapRaster.ts.
 */
import { createProgram } from "./gl-utils";
import { minimapRotation } from "../../game/scene/minimapProjection";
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

// Fragment shader for turned pictures: the ground (north-up at the selected zoom), a boat, a hint or
// heading arrow. Each interface pixel looks up the one picture pixel it turns to, in the client's
// 16.16 fixed point, so nothing is filtered, skipped or drawn twice.
const FS_TURNED = `#version 300 es
precision highp float;
precision highp int;

in vec2 vUV;                          // Position in the rectangle, 1 at uSize

uniform highp sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform vec2 uSize;                   // The rectangle in interface pixels
uniform ivec2 uPivot;                 // The picture pixel at its middle
uniform ivec2 uRotation;              // cos, sin * 65536, over the scale
uniform ivec2 uMaskOffset;            // The rectangle's corner in the mask
uniform bool uMasked;

out vec4 fragColor;

bool outside(ivec2 p, ivec2 size) {
    return any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, size));
}

void main() {
    // At a pixel's exact edge the next one is drawn, whatever the division left.
    ivec2 pixel = ivec2(floor(vUV * uSize + 0.00001));
    if (uMasked) {
        ivec2 m = pixel + uMaskOffset;
        if (outside(m, textureSize(uMaskTexture, 0)) || texelFetch(uMaskTexture, m, 0).a > 0.5) {
            discard;
        }
    }
    ivec2 d = pixel - (ivec2(uSize) >> 1);
    ivec2 p = ivec2(d.x * uRotation.x + d.y * uRotation.y,
                    d.y * uRotation.x - d.x * uRotation.y);
    p = (p >> 16) + uPivot;
    if (outside(p, textureSize(uTexture, 0))) {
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
    /** The part of a sprite's canvas its pixels fill; the whole of it when absent. */
    trim?: { x: number; y: number; w: number; h: number };
}

/** A marker's place in whole interface pixels from the minimap's middle, turned with the map. */
export interface MarkerPoint {
    east: number;
    north: number;
    /** Squared distance before turning. */
    distanceSquared: number;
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
    /** The minimap's zoom, in interface pixels per tile. */
    pixelsPerTile: number;
    /** Whether an interface pixel shows the map. */
    contains?(x: number, y: number): boolean;
}

/** Quad corner UVs, in drawQuad's vertex order. */
const OVERLAY_CORNERS = [0, 0, 1, 0, 1, 1, 0, 1] as const;

/** The nearest screen pixel; a fractional interface scale can leave an exact half just under it. */
const wholePixel = (value: number): number => Math.round(value + 1e-9);

/** The client marks nothing further than this many interface pixels away. */
const MARKER_REACH = 80;

export class MinimapRenderer {
    private gl: WebGL2RenderingContext;
    private proj: Float32Array;

    // Shader programs
    private progTurned!: WebGLProgram;
    private progOverlay!: WebGLProgram;
    private progSolid!: WebGLProgram;

    // Uniform locations - Surface
    private uProj_sf!: WebGLUniformLocation;
    private uTexture_sf!: WebGLUniformLocation;
    private uMaskTexture_sf!: WebGLUniformLocation;
    private uSize_sf!: WebGLUniformLocation;
    private uPivot_sf!: WebGLUniformLocation;
    private uMaskOffset_sf!: WebGLUniformLocation;
    private uMasked_sf!: WebGLUniformLocation;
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
    private dotLength = 0;
    private dotTexture?: WebGLTexture;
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
    private yaw14 = 0;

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
        this.progTurned = createProgram(gl, VS_OVERLAY, FS_TURNED);
        this.progOverlay = createProgram(gl, VS_OVERLAY, FS_OVERLAY);
        this.progSolid = createProgram(gl, VS_SOLID, FS_SOLID);

        // Get uniform locations - Surface
        this.uProj_sf = gl.getUniformLocation(this.progTurned, "uProj")!;
        this.uTexture_sf = gl.getUniformLocation(this.progTurned, "uTexture")!;
        this.uMaskTexture_sf = gl.getUniformLocation(this.progTurned, "uMaskTexture")!;
        this.uSize_sf = gl.getUniformLocation(this.progTurned, "uSize")!;
        this.uPivot_sf = gl.getUniformLocation(this.progTurned, "uPivot")!;
        this.uMaskOffset_sf = gl.getUniformLocation(this.progTurned, "uMaskOffset")!;
        this.uMasked_sf = gl.getUniformLocation(this.progTurned, "uMasked")!;
        this.uRotation_sf = gl.getUniformLocation(this.progTurned, "uRotation")!;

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
        Object.assign(this, minimapRotation(cameraYaw));

        this.dotLength = 0;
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
    ) {
        const { gl, mask, raster } = this;
        if (!mask || maps.length === 0) return;
        const changed = raster.update(maps, mapScenes, {
            fineX,
            fineY,
            zoom: mask.pixelsPerTile,
            maskWidth: mask.spriteWidth,
            maskHeight: mask.spriteHeight,
        });

        const resized = this.surfaceSide !== raster.side;
        if (resized) {
            if (this.surfaceTexture) gl.deleteTexture(this.surfaceTexture);
            this.surfaceTexture = gl.createTexture()!;
            this.surfaceSide = raster.side;
        }
        gl.activeTexture(gl.TEXTURE0);
        this.bindNearestTexture(this.surfaceTexture!);
        if (resized || changed) {
            // Other uploads leave these set, and they would flip or alter the picture.
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, raster.side, raster.side, 0,
                gl.RGBA, gl.UNSIGNED_BYTE, raster.bytes);
        }
        const middle = raster.side >> 1;
        this.drawTurned(this.surfaceTexture!, 0, 0, mask.spriteWidth, mask.spriteHeight,
            middle, middle, this.cos16, this.sin16, true);
    }

    /**
     * Draws a picture turned about its pixel (pivotX, pivotY), inside a rectangle of whole interface
     * pixels from the mask's corner. `cos` and `sin` are 16.16, divided by the picture's scale.
     */
    private drawTurned(
        texture: WebGLTexture, left: number, top: number, width: number, height: number,
        pivotX: number, pivotY: number, cos: number, sin: number, masked: boolean,
    ) {
        const { gl, mask } = this;
        if (!mask || width <= 0 || height <= 0) return;
        gl.useProgram(this.progTurned);
        gl.uniformMatrix4fv(this.uProj_sf, false, this.proj);
        gl.uniform2f(this.uSize_sf, width, height);
        gl.uniform2i(this.uPivot_sf, pivotX, pivotY);
        gl.uniform2i(this.uRotation_sf, cos, sin);
        gl.uniform2i(this.uMaskOffset_sf, left, top);
        gl.uniform1i(this.uMasked_sf, masked ? 1 : 0);
        gl.uniform1i(this.uTexture_sf, 0);
        gl.uniform1i(this.uMaskTexture_sf, 1);
        gl.activeTexture(gl.TEXTURE1);
        this.bindNearestTexture(mask.tex);
        gl.activeTexture(gl.TEXTURE0);
        this.bindNearestTexture(texture);
        // Whole screen pixels; the shader still counts interface pixels from the exact corner.
        const { scale } = mask;
        const x = mask.x + wholePixel(left * scale);
        const y = mask.y + wholePixel(top * scale);
        const w = Math.max(1, Math.ceil(width * scale - 0.5 - 1e-9));
        const h = Math.max(1, Math.ceil(height * scale - 0.5 - 1e-9));
        this.drawQuad(x, y, x + w, y + h, w / (width * scale), h / (height * scale));
    }

    /** Draw a rectangle covering the whole texture with the current program. */
    private drawQuad(x0: number, y0: number, x1: number, y1: number, uEnd = 1, vEnd = 1) {
        const gl = this.gl;
        const corners = OVERLAY_CORNERS;
        for (let i = 0; i < 4; i++) {
            const u = corners[i * 2];
            const v = corners[i * 2 + 1];
            this.quadVerts[i * 4] = u ? x1 : x0;
            this.quadVerts[i * 4 + 1] = v ? y1 : y0;
            this.quadVerts[i * 4 + 2] = u * uEnd;
            this.quadVerts[i * 4 + 3] = v * vEnd;
        }
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.quadVerts, gl.DYNAMIC_DRAW);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    /**
     * Where the client puts a marker: whole interface pixels from the minimap's middle, cut to
     * pixels before it is turned. Undefined past `reach`.
     * @param fineX Position relative to the middle, in 1/128 tiles, east and north
     */
    projectMarker(fineX: number, fineY: number, reach = MARKER_REACH): MarkerPoint | undefined {
        const zoom = this.mask?.pixelsPerTile ?? 0;
        const dx = Math.trunc((fineX * zoom) / 128);
        const dy = Math.trunc((fineY * zoom) / 128);
        const distanceSquared = dx * dx + dy * dy;
        // Dots and icons reach their limit; the client drops a hint exactly at its own.
        if (reach === MARKER_REACH ? distanceSquared > reach * reach : distanceSquared >= reach * reach) {
            return undefined;
        }
        const { cos16, sin16 } = this;
        return {
            east: (dy * sin16 + dx * cos16) >> 16,
            north: (dy * cos16 - dx * sin16) >> 16,
            distanceSquared,
        };
    }

    /** An upright sprite's rectangle on the screen: x0, y0, x1, y1. */
    private markerRect(tex: MinimapTexture, point: MarkerPoint): [number, number, number, number] {
        const mask = this.mask!;
        // Past 50 px the client draws the sprite through the mask, from its trimmed corner.
        const trimmed = point.distanceSquared > 2500;
        const x = (mask.spriteWidth >> 1) + point.east - (tex.w >> 1) - (trimmed ? tex.trim?.x ?? 0 : 0);
        const y = (mask.spriteHeight >> 1) - point.north - (tex.h >> 1) - (trimmed ? tex.trim?.y ?? 0 : 0);
        const left = mask.x + wholePixel(x * mask.scale);
        const top = mask.y + wholePixel(y * mask.scale);
        return [left, top, left + tex.w * mask.scale, top + tex.h * mask.scale];
    }

    /** Draw an upright marker: a map icon, the destination flag, a hint near enough to show. */
    drawMarker(tex: MinimapTexture, point: MarkerPoint) {
        if (!this.mask) return;
        const rect = this.markerRect(tex, point);
        this.useMinimapProgram(this.progOverlay);
        this.gl.activeTexture(this.gl.TEXTURE0);
        this.bindNearestTexture(tex.tex);
        this.drawQuad(...rect);
    }

    /** Draw a map icon at a position in 1/128 tiles from the minimap's middle, east and north. */
    drawIcon(tex: MinimapTexture, fineX: number, fineY: number) {
        const point = this.projectMarker(fineX, fineY);
        if (point) this.drawMarker(tex, point);
    }

    /** Queue a dot. Later dots cover earlier ones, so a change of sprite draws the queue first. */
    queueDot(tex: MinimapTexture, point: MarkerPoint) {
        if (!this.mask) return;
        if (this.dotTexture !== tex.tex) this.flushDots();
        this.dotTexture = tex.tex;
        const [x0, y0, x1, y1] = this.markerRect(tex, point);
        if (this.dotLength + 24 > this.dotBuffer.length) {
            const larger = new Float32Array(this.dotBuffer.length * 2);
            larger.set(this.dotBuffer);
            this.dotBuffer = larger;
        }
        this.dotBuffer.set([
            x0, y0, 0, 0, x1, y0, 1, 0, x1, y1, 1, 1,
            x0, y0, 0, 0, x1, y1, 1, 1, x0, y1, 0, 1,
        ], this.dotLength);
        this.dotLength += 24;
    }

    /** Draw the queued dots. */
    flushDots() {
        if (this.dotLength === 0) return;
        const gl = this.gl;
        this.useMinimapProgram(this.progOverlay);
        gl.activeTexture(gl.TEXTURE0);
        this.bindNearestTexture(this.dotTexture!);
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.dotBuffer.subarray(0, this.dotLength), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, this.dotLength / 4);
        this.dotLength = 0;
    }

    /** Draw a boat, scaled with the zoom and turned to its heading (0-2047). */
    drawShip(tex: MinimapTexture, point: MarkerPoint, orientation: number) {
        const mask = this.mask;
        if (!mask) return;
        const trim = tex.trim ?? { x: 0, y: 0, w: tex.w, h: tex.h };
        const scale = Math.trunc(mask.pixelsPerTile * 64);
        // The client turns it by 16383 less the heading, hence the one over.
        const angle = (((this.yaw14 + ((orientation | 0) << 3) + 8193) & 16383) * Math.PI) / 8192;
        const cos = Math.trunc(Math.cos(angle) * 65536);
        const sin = Math.trunc(Math.sin(angle) * 65536);
        const width = (tex.w * scale) >> 8;
        const height = (tex.h * scale) >> 8;
        this.drawTurned(
            tex.tex,
            (mask.spriteWidth >> 1) + point.east - (width >> 1),
            (mask.spriteHeight >> 1) - point.north - (height >> 1),
            width, height, trim.x + (trim.w >> 1), trim.y + (trim.h >> 1),
            Math.trunc((cos * 256) / scale), Math.trunc((sin * 256) / scale), true,
        );
    }

    /** The helm heading (0-15) a point on the screen is towards, or undefined off the minimap. */
    headingAt(screenX: number, screenY: number): number | undefined {
        const mask = this.mask;
        if (!mask) return undefined;
        const x = Math.floor((screenX - mask.x) / mask.scale);
        const y = Math.floor((screenY - mask.y) / mask.scale);
        if (!mask.contains?.(x, y)) return undefined;
        const direction = Math.round(
            Math.atan2(y - (mask.spriteHeight >> 1), x - (mask.spriteWidth >> 1)) / 0.0030679615,
        ) - 512 - (this.yaw14 >> 3);
        return ((direction + 64) & 2047) >> 7;
    }

    /** Draw a helm heading (0-15) 30 pixels from the middle. */
    drawHeading(tex: MinimapTexture, heading: number) {
        const mask = this.mask;
        if (!mask) return;
        const trim = tex.trim ?? { x: 0, y: 0, w: tex.w, h: tex.h };
        const index = ((this.yaw14 >> 3) + heading * 128) & 2047;
        const angle = (index * Math.PI) / 1024;
        const half = Math.max(trim.w, trim.h) >> 1;
        this.drawArrow(
            tex,
            (mask.spriteWidth >> 1) - ((30 * Math.trunc(65536 * Math.sin(angle))) >> 16) - half,
            (mask.spriteHeight >> 1) + ((30 * Math.trunc(65536 * Math.cos(angle))) >> 16) - half,
            trim.w, trim.h, trim.x + (trim.w >> 1), trim.y + (trim.h >> 1), index * 0.0030679615,
        );
    }

    /** Draw a hint's arrow just inside the rim, pointing at a target beyond it. */
    drawEdgeArrow(tex: MinimapTexture, point: MarkerPoint) {
        const mask = this.mask;
        if (!mask) return;
        const angle = Math.atan2(point.east, point.north);
        const radius = (mask.spriteWidth >> 1) - 25;
        this.drawArrow(
            tex,
            (mask.spriteWidth >> 1) + Math.trunc(Math.sin(angle) * radius) - 10,
            (mask.spriteHeight >> 1) - Math.trunc(Math.cos(angle) * radius) - 20,
            20, 20, 15, 15, angle,
        );
    }

    private drawArrow(
        tex: MinimapTexture, left: number, top: number, width: number, height: number,
        pivotX: number, pivotY: number, angle: number,
    ) {
        const { width: screenWidth, height: screenHeight } = this.gl.canvas;
        const { scale } = this.mask!;
        // The client's pivot moves by one pixel when the interface is an odd number of pixels wide or high.
        if (angle < Math.PI / 2 || angle > (3 * Math.PI) / 2) {
            pivotX += Math.round(screenWidth / scale) & 1;
            pivotY += Math.round(screenHeight / scale) & 1;
        }
        this.drawTurned(tex.tex, left, top, width, height, pivotX, pivotY,
            Math.trunc(Math.cos(angle) * 65536), Math.trunc(Math.sin(angle) * 65536), false);
    }

    /** Draw the local player's white square, 3 x 3: on the middle pixel, or where they stand on the boat they steer. */
    drawLocalPlayer({ east, north }: { east: number; north: number } = { east: 0, north: 0 }) {
        const { gl, mask } = this;
        if (!mask) return;
        this.useMinimapProgram(this.progSolid);
        gl.uniform4fv(this.uColor_solid, [1, 1, 1, 1]);
        const left = mask.x + wholePixel(((mask.spriteWidth >> 1) + east - 1) * mask.scale);
        const top = mask.y + wholePixel(((mask.spriteHeight >> 1) - north - 1) * mask.scale);
        this.drawQuad(left, top, left + 3 * mask.scale, top + 3 * mask.scale);
    }

    /** A rectangle of one colour round a point of the screen. */
    drawRect(x: number, y: number, width: number, height: number, colour: [number, number, number, number]) {
        this.useMinimapProgram(this.progSolid);
        this.gl.uniform4fv(this.uColor_solid, colour);
        this.drawQuad(x - width / 2, y - height / 2, x + width / 2, y + height / 2);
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
