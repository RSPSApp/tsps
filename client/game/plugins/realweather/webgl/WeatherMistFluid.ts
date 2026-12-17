import { MIST_DENSITY_HIGH, MIST_DENSITY_LOW, MIST_DENSITY_SCALE } from "../WeatherMistDistance";

export interface MistStroke {
    readonly x: number;
    readonly z: number;
    readonly fromX: number;
    readonly fromZ: number;
    readonly speed: number;
}

interface FluidState {
    vx: Float32Array;
    vz: Float32Array;
    density: Float32Array;
    dx: Float32Array;
    dz: Float32Array;
}

export type MistTerrainSampler = (x: number, z: number, data: Float32Array, offset: number) => void;

const FRACT = (value: number) => value - Math.floor(value);
const CLAMP = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function smoothstep(low: number, high: number, value: number): number {
    const t = CLAMP((value - low) / (high - low), 0, 1);
    return t * t * (3 - 2 * t);
}

function hash(x: number, z: number): number {
    const a = FRACT(x * 0.1031), b = FRACT(z * 0.1031);
    const shift = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
    return FRACT((a + b + 2 * shift) * (a + shift));
}

function noise(x: number, z: number): number {
    const ix = Math.floor(x), iz = Math.floor(z);
    const t = smoothstep(0, 1, x - ix), u = smoothstep(0, 1, z - iz);
    const a = hash(ix, iz) * (1 - t) + hash(ix + 1, iz) * t;
    const b = hash(ix, iz + 1) * (1 - t) + hash(ix + 1, iz + 1) * t;
    return a * (1 - u) + b * u;
}

function restDensity(x: number, z: number): number {
    const broad = noise(x * 0.19, z * 0.26);
    const detail = noise(x * 0.54, z * 0.54);
    return smoothstep(MIST_DENSITY_LOW, MIST_DENSITY_HIGH, broad * 0.73 + detail * 0.27) * MIST_DENSITY_SCALE;
}

/**
 * Shallow staggered fluid grid. Each cell owns density and its +X/+Z velocity faces.
 * The pressure solve uses the same open faces for divergence and pressure gradients.
 */
export class WeatherMistFluid {
    private state: FluidState;
    private next: FluidState;
    private terrain: Float32Array;
    private nextTerrain: Float32Array;
    private readonly rest: Float32Array;
    private readonly east: Float32Array;
    private readonly south: Float32Array;
    private readonly inverseDegree: Float32Array;
    private readonly curl: Float32Array;
    private readonly divergence: Float32Array;
    private readonly pressure: Float32Array;
    private readonly pressureNext: Float32Array;
    private readonly densityForward: Float32Array;
    private readonly trace: Float32Array;
    readonly pixels: Uint8Array;
    readonly region = new Float32Array(4);
    private originX = NaN;
    private originZ = NaN;

    constructor(readonly size: number, readonly cell: number, private readonly pressureIterations: number) {
        const count = size ** 2;
        const field = () => new Float32Array(count);
        const state = () => ({ vx: field(), vz: field(), density: field(), dx: field(), dz: field() });
        this.state = state();
        this.next = state();
        this.terrain = new Float32Array(count * 4);
        this.nextTerrain = new Float32Array(count * 4);
        this.rest = field();
        this.east = field();
        this.south = field();
        this.inverseDegree = field();
        this.curl = field();
        this.divergence = field();
        this.pressure = field();
        this.pressureNext = field();
        this.densityForward = field();
        this.trace = new Float32Array(count * 2);
        this.pixels = new Uint8Array(count * 4);
    }

    sync(x: number, z: number, sample: MistTerrainSampler, reset: boolean): void {
        const { size, cell, rest, east, south, inverseDegree } = this;
        const previousTerrain = this.terrain;
        const terrain = this.nextTerrain;
        this.terrain = terrain;
        this.nextTerrain = previousTerrain;
        const span = size * cell;
        const ox = Math.floor((x - span * 0.5) / cell) * cell;
        const oz = Math.floor((z - span * 0.5) / cell) * cell;
        const sx = Math.round((ox - this.originX) / cell);
        const sz = Math.round((oz - this.originZ) / cell);
        const reuse = !reset && Number.isFinite(sx + sz) && Math.abs(sx) < size && Math.abs(sz) < size;
        const { state, next } = this;

        terrain.fill(0);
        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                const i = row * size + col;
                const wx = ox + (col + 0.5) * cell;
                const wz = oz + (row + 0.5) * cell;
                const offset = i * 4;
                sample(wx, wz, terrain, offset);
                terrain[offset + 1] *= 1 - smoothstep(0.22, 0.86, terrain[offset + 2]);
                const oldX = col + sx, oldZ = row + sz;
                const old = oldZ * size + oldX;
                const overlap = reuse && oldX >= 0 && oldX < size && oldZ >= 0 && oldZ < size;
                const oldOpen = overlap ? previousTerrain[old * 4 + 1] : 0;
                const newOpen = terrain[offset + 1];
                const seed = restDensity(wx, wz);
                const continuous = oldOpen > 0.0001 && newOpen > 0.0001 &&
                    Math.abs(previousTerrain[old * 4] - terrain[offset]) < 0.5;
                rest[i] = seed * newOpen;
                next.density[i] = continuous ? CLAMP(state.density[old] + seed * (newOpen - oldOpen), 0, 2.25) : rest[i];
                next.vx[i] = continuous ? state.vx[old] : 0;
                next.vz[i] = continuous ? state.vz[old] : 0;
                next.dx[i] = continuous ? state.dx[old] : 0;
                next.dz[i] = continuous ? state.dz[old] : 0;
            }
        }

        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                const i = row * size + col;
                east[i] = col + 1 < size ? this.faceOpenness(i, i + 1) : 0;
                south[i] = row + 1 < size ? this.faceOpenness(i, i + size) : 0;
                next.vx[i] *= Number(east[i] > 0);
                next.vz[i] *= Number(south[i] > 0);
                if (terrain[i * 4 + 1] <= 0) {
                    next.density[i] = 0;
                    next.dx[i] = 0;
                    next.dz[i] = 0;
                }
            }
        }
        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                const i = row * size + col;
                const sum = east[i] + south[i] + (col > 0 ? east[i - 1] : 0) + (row > 0 ? south[i - size] : 0);
                inverseDegree[i] = sum > 0.0001 ? 1 / sum : 0;
            }
        }
        this.swap();
        if (!reuse || sx !== 0 || sz !== 0) this.curl.fill(0);
        this.originX = ox;
        this.originZ = oz;
        this.region.set([ox, oz, span, 1 / span]);
        this.pack();
    }

    private faceOpenness(i: number, j: number): number {
        const { terrain } = this;
        const overlap = Math.min(terrain[i * 4 + 1], terrain[j * 4 + 1]);
        const riser = Math.abs(terrain[i * 4] - terrain[j * 4]);
        return overlap * (1 - smoothstep(0.55, 1.15, riser));
    }

    step(dt: number, strokes: readonly MistStroke[]): void {
        this.advectVelocity(dt);
        for (const stroke of strokes) this.stir(stroke, dt);
        this.confineVorticity(dt);
        this.project();
        this.advectDensity(dt);
        for (const stroke of strokes) this.redistributeDensity(stroke, dt);
        this.swap();
        this.pack();
    }

    settle(): void {
        const { state } = this;
        state.vx.fill(0);
        state.vz.fill(0);
        state.dx.fill(0);
        state.dz.fill(0);
        state.density.set(this.rest);
        this.curl.fill(0);
        this.pack();
    }

    private swap(): void {
        [this.state, this.next] = [this.next, this.state];
    }

    private sample(data: Float32Array, x: number, z: number): number {
        const size = this.size;
        x = CLAMP(x, 0, size - 1.001);
        z = CLAMP(z, 0, size - 1.001);
        const col = Math.floor(x), row = Math.floor(z);
        const i = row * size + col;
        const dx = x - col, dz = z - row;
        return (data[i] * (1 - dx) + data[i + 1] * dx) * (1 - dz) +
            (data[i + size] * (1 - dx) + data[i + size + 1] * dx) * dz;
    }

    private advectVelocity(dt: number): void {
        const { size, cell, state, next, east, south } = this;
        const travel = dt / cell;
        const drag = Math.exp(-dt * 0.88);
        for (let z = 0; z < size; z++) {
            for (let x = 0; x < size; x++) {
                const i = z * size + x;
                const u = state.vx[i], v = state.vz[i];
                const centerX = (u + (x > 0 ? state.vx[i - 1] : 0)) * 0.5;
                const centerZ = (v + (z > 0 ? state.vz[i - size] : 0)) * 0.5;
                const upstreamX = centerX > 0 ? (x > 0 ? east[i - 1] : 0) : east[i];
                const upstreamZ = centerZ > 0 ? (z > 0 ? south[i - size] : 0) : south[i];
                const bx = x - centerX * travel * upstreamX;
                const bz = z - centerZ * travel * upstreamZ;
                const moving = centerX !== 0 || centerZ !== 0;
                next.vx[i] = east[i] > 0 ? (moving ? this.sample(state.vx, bx, bz) : u) * drag : 0;
                next.vz[i] = south[i] > 0 ? (moving ? this.sample(state.vz, bx, bz) : v) * drag : 0;
            }
        }
    }

    private stir(stroke: MistStroke, dt: number): void {
        const { size, cell, next } = this;
        const x = (stroke.x - this.originX) / cell - 0.5;
        const z = (stroke.z - this.originZ) / cell - 0.5;
        const dx = stroke.x - stroke.fromX, dz = stroke.z - stroke.fromZ;
        const distance = Math.hypot(dx, dz);
        const hx = dx / distance, hz = dz / distance;
        const strength = Math.min(1.3, stroke.speed / 2.6) * dt;
        const radius = 2.4 / cell;
        for (let row = Math.max(0, Math.ceil(z - radius)); row <= Math.min(size - 1, Math.floor(z + radius)); row++) {
            for (let col = Math.max(0, Math.ceil(x - radius)); col <= Math.min(size - 1, Math.floor(x + radius)); col++) {
                const rx = (col - x) * cell, rz = (row - z) * cell;
                const along = rx * hx + rz * hz;
                const across = -rx * hz + rz * hx;
                const left = across + 0.72, right = across - 0.72;
                const trail = along + 0.40;
                if (!this.canReach(Math.round(x), Math.round(z), col, row)) continue;
                // Curl of the paired potentials keeps the added rotation local.
                const leftWeight = Math.exp(-1.25 * (trail * trail + left * left));
                const rightWeight = Math.exp(-1.25 * (trail * trail + right * right));
                const tangential = 10.2 * (left * leftWeight - right * rightWeight);
                const transverse = 10.2 * trail * (rightWeight - leftWeight);
                const push = 7.0 * Math.exp(-2.1 * along * along - 2.45 * across * across);
                const i = row * size + col;
                next.vx[i] += strength * (hx * (push + tangential) - hz * transverse) * this.east[i];
                next.vz[i] += strength * (hz * (push + tangential) + hx * transverse) * this.south[i];
            }
        }
    }

    private confineVorticity(dt: number): void {
        const { size, cell, curl, next, east, south } = this;
        const { vx, vz } = next;
        const scale = 0.5 / cell;
        curl.fill(0);
        for (let row = 1; row < size - 1; row++) {
            for (let col = 1; col < size - 1; col++) {
                const i = row * size + col;
                const dzdx = (vz[i + 1] - vz[i]) * east[i] + (vz[i] - vz[i - 1]) * east[i - 1];
                const dxdz = (vx[i + size] - vx[i]) * south[i] + (vx[i] - vx[i - size]) * south[i - size];
                curl[i] = (dzdx - dxdz) * scale;
            }
        }
        const confinement = cell * 1.18 * dt;
        for (let row = 1; row < size - 1; row++) {
            for (let col = 1; col < size - 1; col++) {
                const i = row * size + col;
                const center = Math.abs(curl[i]);
                const dx = (Math.abs(curl[i + 1]) - center) * east[i] + (center - Math.abs(curl[i - 1])) * east[i - 1];
                const dz = (Math.abs(curl[i + size]) - center) * south[i] + (center - Math.abs(curl[i - size])) * south[i - size];
                const turn = curl[i] * confinement / Math.max(0.0001, Math.hypot(dx, dz));
                vx[i] = CLAMP(vx[i] + dz * turn * east[i], -3.4, 3.4);
                vz[i] = CLAMP(vz[i] - dx * turn * south[i], -3.4, 3.4);
            }
        }
    }

    private project(): void {
        const { size, cell, east, south, inverseDegree, divergence, next } = this;
        const { vx, vz } = next;
        let pressure = this.pressure, output = this.pressureNext;
        pressure.fill(0);
        for (let z = 0; z < size; z++) {
            for (let x = 0; x < size; x++) {
                const i = z * size + x;
                const west = x > 0 ? vx[i - 1] : 0;
                const north = z > 0 ? vz[i - size] : 0;
                divergence[i] = (vx[i] - west + vz[i] - north) * cell;
            }
        }
        for (let pass = 0; pass < this.pressureIterations; pass++) {
            for (let z = 0; z < size; z++) {
                for (let x = 0; x < size; x++) {
                    const i = z * size + x;
                    const w = x > 0 ? east[i - 1] * pressure[i - 1] : 0;
                    const n = z > 0 ? south[i - size] * pressure[i - size] : 0;
                    const e = x < size - 1 ? east[i] * pressure[i + 1] : 0;
                    const s = z < size - 1 ? south[i] * pressure[i + size] : 0;
                    output[i] = (w + n + e + s - divergence[i]) * inverseDegree[i];
                }
            }
            [pressure, output] = [output, pressure];
        }
        for (let z = 0; z < size; z++) {
            for (let x = 0; x < size; x++) {
                const i = z * size + x;
                if (east[i] > 0) vx[i] -= east[i] * (pressure[i + 1] - pressure[i]) / cell;
                if (south[i] > 0) vz[i] -= south[i] * (pressure[i + size] - pressure[i]) / cell;
            }
        }
    }

    private advectDensity(dt: number): void {
        const { size, cell, state, next, terrain, trace, densityForward, rest } = this;
        const travel = dt / cell;
        const settleDensity = 1 - Math.exp(-dt * 0.52);
        const settleDetail = Math.exp(-dt * 0.66);
        for (let z = 0; z < size; z++) {
            for (let x = 0; x < size; x++) {
                const i = z * size + x;
                const u = (next.vx[i] + (x > 0 ? next.vx[i - 1] : 0)) * 0.5;
                const v = (next.vz[i] + (z > 0 ? next.vz[i - size] : 0)) * 0.5;
                // Keep the trace within one cell at an obstacle. The weighted faces already
                // reduce normal motion, and short traces cannot tunnel across a closed cell.
                const upstreamX = u > 0 ? (x > 0 ? this.east[i - 1] : 0) : this.east[i];
                const upstreamZ = v > 0 ? (z > 0 ? this.south[i - size] : 0) : this.south[i];
                const dx = CLAMP(u * travel, -0.76, 0.76) * upstreamX;
                const dz = CLAMP(v * travel, -0.76, 0.76) * upstreamZ;
                trace[i * 2] = dx;
                trace[i * 2 + 1] = dz;
                if (terrain[i * 4 + 1] <= 0) {
                    densityForward[i] = 0;
                    next.dx[i] = 0;
                    next.dz[i] = 0;
                } else if (dx === 0 && dz === 0) {
                    densityForward[i] = state.density[i];
                    next.dx[i] = state.dx[i] * settleDetail;
                    next.dz[i] = state.dz[i] * settleDetail;
                } else {
                    densityForward[i] = this.sample(state.density, x - dx, z - dz);
                    next.dx[i] = (this.sample(state.dx, x - dx, z - dz) - dx * cell) * settleDetail;
                    next.dz[i] = (this.sample(state.dz, x - dx, z - dz) - dz * cell) * settleDetail;
                }
            }
        }
        for (let z = 0; z < size; z++) {
            for (let x = 0; x < size; x++) {
                const i = z * size + x;
                const dx = trace[i * 2], dz = trace[i * 2 + 1];
                let density = densityForward[i];
                const canReverseX = dx === 0 || (dx > 0 ? this.east[i] : x > 0 ? this.east[i - 1] : 0) >= 0.99;
                const canReverseZ = dz === 0 || (dz > 0 ? this.south[i] : z > 0 ? this.south[i - size] : 0) >= 0.99;
                if (terrain[i * 4 + 1] > 0 && (dx !== 0 || dz !== 0) && canReverseX && canReverseZ) {
                    // Limit the MacCormack correction to the source footprint's range.
                    const cx = Math.floor(CLAMP(x - dx, 0, size - 1.001));
                    const cz = Math.floor(CLAMP(z - dz, 0, size - 1.001));
                    const a = cz * size + cx;
                    const b = a + size;
                    const old = state.density;
                    const low = Math.min(old[a], old[a + 1], old[b], old[b + 1]);
                    const high = Math.max(old[a], old[a + 1], old[b], old[b + 1]);
                    const back = this.sample(densityForward, x + dx, z + dz);
                    density = CLAMP(density + (old[i] - back) * 0.5, low, high);
                }
                next.density[i] = density + (rest[i] - density) * settleDensity;
            }
        }
    }

    private redistributeDensity(stroke: MistStroke, dt: number): void {
        const { size, cell, next, terrain } = this;
        const x = (stroke.x - this.originX) / cell - 0.5;
        const z = (stroke.z - this.originZ) / cell - 0.5;
        const dx = stroke.x - stroke.fromX, dz = stroke.z - stroke.fromZ;
        const distance = Math.hypot(dx, dz), hx = dx / distance, hz = dz / distance;
        const squeeze = 1 - Math.exp(-Math.min(stroke.speed, 4) * dt * 5.45);
        const radius = 1.7 / cell;
        const left = Math.max(0, Math.ceil(x - radius)), right = Math.min(size - 1, Math.floor(x + radius));
        const top = Math.max(0, Math.ceil(z - radius)), bottom = Math.min(size - 1, Math.floor(z + radius));
        let removed = 0, shoulderWeight = 0;
        // Use an elliptical moving footprint with soft shoulders. Transfer density
        // from the hollow into the banks instead of simply erasing it along the path.
        for (let row = top; row <= bottom; row++) {
            for (let col = left; col <= right; col++) {
                const rx = (col - x) * cell, rz = (row - z) * cell;
                const along = rx * hx + rz * hz;
                const across = Math.abs(-rx * hz + rz * hx);
                const i = row * size + col;
                if (!this.canReach(Math.round(x), Math.round(z), col, row)) continue;
                const core = Math.max(0, 1 - (along + distance * 0.45) ** 2 * 0.92 - across ** 2 * 2.6);
                const lost = next.density[i] * core * core * squeeze;
                next.density[i] -= lost;
                removed += lost;
                shoulderWeight += this.shoulder(along, across) * terrain[i * 4 + 1];
            }
        }
        if (removed <= 0 || shoulderWeight <= 0) return;
        const replenish = removed * 0.88 / shoulderWeight;
        for (let row = top; row <= bottom; row++) {
            for (let col = left; col <= right; col++) {
                const rx = (col - x) * cell, rz = (row - z) * cell;
                const i = row * size + col;
                if (!this.canReach(Math.round(x), Math.round(z), col, row)) continue;
                const weight = this.shoulder(rx * hx + rz * hz, Math.abs(-rx * hz + rz * hx));
                next.density[i] = Math.min(2.25, next.density[i] + replenish * weight * terrain[i * 4 + 1]);
            }
        }
    }

    private canReach(fromX: number, fromZ: number, toX: number, toZ: number): boolean {
        const { size, east, south } = this;
        if (fromX < 0 || fromX >= size || fromZ < 0 || fromZ >= size) return false;
        const steps = Math.max(Math.abs(toX - fromX), Math.abs(toZ - fromZ));
        let x = fromX, z = fromZ;
        for (let step = 1; step <= steps; step++) {
            const nextX = Math.round(fromX + (toX - fromX) * step / steps);
            const nextZ = Math.round(fromZ + (toZ - fromZ) * step / steps);
            if (nextX !== x && east[z * size + Math.min(x, nextX)] <= 0) return false;
            if (nextZ !== z && south[Math.min(z, nextZ) * size + nextX] <= 0) return false;
            x = nextX;
            z = nextZ;
        }
        return this.terrain[(toZ * size + toX) * 4 + 1] > 0;
    }

    private shoulder(along: number, across: number): number {
        const shape = Math.max(0, 1 - (along + 0.12) ** 2 * 1.17 - (across - 0.94) ** 2 * 6.7);
        return shape * shape;
    }

    private pack(): void {
        const { state, pixels, rest, curl } = this;
        for (let i = 0; i < rest.length; i++) {
            const offset = i * 4;
            pixels[offset] = CLAMP(Math.round(128 + (state.density[i] - rest[i]) * 80), 0, 255);
            pixels[offset + 1] = CLAMP(Math.round(128 + state.dx[i] * 64), 0, 255);
            pixels[offset + 2] = CLAMP(Math.round(128 + state.dz[i] * 64), 0, 255);
            pixels[offset + 3] = Math.min(255, Math.round(Math.abs(curl[i]) * 54));
        }
    }
}
