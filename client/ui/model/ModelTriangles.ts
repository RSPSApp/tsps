/** Floats a vertex takes: x, y (picture pixels), depth, r, g, b (0-255; shade in r when textured), alpha (0-1), u, v. */
export const MODEL_VERTEX_FLOATS = 9;

export type ModelTexture = { size: number; pixels: Int32Array };

/** Consecutive vertices drawn with one texture (or none), in painter's order. */
export type ModelTriangleRun = { texture: ModelTexture | undefined; first: number; count: number };

/**
 * An interface model's triangles as Model2DRenderer projects and orders them, for the GPU to fill
 * (GLRenderer.renderModelTexture) instead of its software fill. The memory is kept between models.
 */
export class ModelTriangles {
    /** Whether the last render filled this: a model needing a depth buffer is drawn in software. */
    filled = false;
    width = 0;
    height = 0;
    data = new Float32Array(MODEL_VERTEX_FLOATS * 3 * 1024);
    vertexCount = 0;
    readonly runs: ModelTriangleRun[] = [];

    begin(width: number, height: number): void {
        this.filled = true;
        this.width = width;
        this.height = height;
        this.vertexCount = 0;
        this.runs.length = 0;
    }

    /** Starts a triangle, whose three vertices follow. */
    triangle(texture: ModelTexture | undefined): void {
        const last = this.runs[this.runs.length - 1];
        if (last && last.texture === texture) last.count += 3;
        else this.runs.push({ texture, first: this.vertexCount, count: 3 });
        const needed = (this.vertexCount + 3) * MODEL_VERTEX_FLOATS;
        if (needed > this.data.length) {
            const grown = new Float32Array(Math.max(needed, this.data.length * 2));
            grown.set(this.data);
            this.data = grown;
        }
    }

    vertex(x: number, y: number, z: number, r: number, g: number, b: number, alpha: number, u: number, v: number): void {
        const data = this.data;
        let at = this.vertexCount++ * MODEL_VERTEX_FLOATS;
        data[at++] = x;
        data[at++] = y;
        data[at++] = z;
        data[at++] = r;
        data[at++] = g;
        data[at++] = b;
        data[at++] = alpha;
        data[at++] = u;
        data[at] = v;
    }
}
