import { WEATHER_SHELTER_RESOLUTION } from "../../../render/loader/WeatherObjectTopData";

// Store a signed distance in an UNORM texture. Positive is open air.
export const WEATHER_DRIFT_REACH = 3;
const SAMPLE_SCALE = WEATHER_SHELTER_RESOLUTION;
const TILE_STEPS = SAMPLE_SCALE * 2;
const DISTANCE_LIMIT = WEATHER_DRIFT_REACH * TILE_STEPS;
const OPEN = 1;
const EAVE = 2;
const INDOOR = 3;
const WALL = 4;
const PAGE_TILES = 8;
const PADDING = WEATHER_DRIFT_REACH + 1;
const MAX_PAGES = 384;
const FLOOR_STEP = 0.31;
const WEST_EDGE = 1;
const SOUTH_EDGE = 2;

interface ShelterPage {
    inputs: Uint32Array;
    floors: Uint16Array;
    field: Uint8Array;
    hard: Uint16Array;
}

interface ShelterAtlas {
    data: Float32Array;
    walls: Uint16Array;
    deposits: number;
    roofs: number;
    originX: number;
    originZ: number;
}

function edgeSteps(first: number, last: number): number {
    if (Math.abs(first) <= FLOOR_STEP && Math.abs(last) <= FLOOR_STEP) return 0;
    let steps = 0;
    for (let i = 0; i < SAMPLE_SCALE; i++) {
        if (Math.abs(first + (last - first) * (i + 0.5) / SAMPLE_SCALE) > FLOOR_STEP) steps |= 1 << i;
    }
    return steps;
}

/** Distance from openings, computed from floor, roof, and wall footprints when the atlas geometry changes. */
export class WeatherShelterField {
    readonly data: Uint8Array;
    readonly hard: Uint16Array;
    revision = 0;
    private readonly inputs: Uint32Array;
    private readonly floors: Uint16Array;
    private readonly floorSteps: Uint8Array;
    private readonly samples: Uint8Array;
    private readonly blockedEdges: Uint8Array;
    private readonly distance: Uint8Array;
    private readonly size: number;
    private readonly activePages: Uint8Array;
    private readonly pagesAcross: number;
    private readonly pages = new Map<string, ShelterPage>();
    private readonly pageTiles = PAGE_TILES + 2 * PADDING;
    private readonly pageInputs = new Uint32Array(this.pageTiles ** 2);
    private readonly pageFloors = new Uint16Array(this.pageTiles ** 2);

    constructor(private readonly tiles: number, private readonly planes: number) {
        this.size = tiles * SAMPLE_SCALE;
        this.pagesAcross = Math.ceil(tiles / PAGE_TILES);
        this.activePages = new Uint8Array(this.pagesAcross ** 2 * planes);
        this.data = new Uint8Array(this.size ** 2 * planes).fill(255);
        this.hard = new Uint16Array(tiles ** 2 * planes);
        this.inputs = new Uint32Array(tiles ** 2 * planes);
        this.floors = new Uint16Array(tiles ** 2);
        this.floorSteps = new Uint8Array(tiles ** 2 * planes);
        this.samples = new Uint8Array(this.size ** 2);
        this.blockedEdges = new Uint8Array(this.samples.length);
        this.distance = new Uint8Array(this.samples.length);
    }

    update({ data, walls, deposits, roofs, originX, originZ }: ShelterAtlas): void {
        const { tiles, planes, floors, floorSteps } = this;
        let changed = this.revision === 0;
        const planeMask = (1 << planes) - 1;
        for (let tile = 0; tile < floors.length; tile++) {
            const index = tile * planes;
            const flags = data[deposits + index + 2];
            const present = (data[deposits + index + 3] & planeMask) | ((flags >> 2) & planeMask);
            const indoors = (flags >> (2 + planes)) & planeMask;
            const floor = present | (indoors << planes);
            changed ||= floors[tile] !== floor;
            floors[tile] = floor;
            for (let plane = 0; plane < planes; plane++) {
                const i = index + plane;
                const coverAndWalls = (data[roofs + i] | (walls[i] << 16)) >>> 0;
                changed ||= this.inputs[i] !== coverAndWalls;
                this.inputs[i] = coverAndWalls;
                const bit = 1 << plane;
                let steps = 0;
                if ((present & bit) !== 0) {
                    const h = (plane * floors.length + tile) * 4;
                    if (tile % tiles > 0 && (floors[tile - 1] & bit) !== 0) {
                        steps = edgeSteps(data[h] - data[h - 3], data[h + 2] - data[h - 1]);
                    }
                    if (tile >= tiles && (floors[tile - tiles] & bit) !== 0) {
                        const neighbor = h - tiles * 4;
                        steps |= edgeSteps(data[h] - data[neighbor + 2], data[h + 1] - data[neighbor + 3]) << SAMPLE_SCALE;
                    }
                }
                changed ||= floorSteps[i] !== steps;
                floorSteps[i] = steps;
            }
        }
        if (!changed) return;
        this.data.fill(255);
        this.hard.fill(0);
        this.markActivePages();
        for (let plane = 0; plane < this.planes; plane++) {
            for (let z = 0; z < this.tiles; z += PAGE_TILES) {
                const row = (plane * this.pagesAcross + z / PAGE_TILES) * this.pagesAcross;
                for (let x = 0; x < this.tiles; x += PAGE_TILES) {
                    if (this.activePages[row + x / PAGE_TILES]) this.paintPage(plane, x, z, originX, originZ);
                }
            }
        }
        this.revision++;
    }

    private markActivePages(): void {
        const { tiles, planes, pagesAcross, activePages } = this;
        activePages.fill(0);
        for (let tile = 0; tile < this.floors.length; tile++) {
            const x = tile % tiles, z = Math.floor(tile / tiles);
            for (let plane = 0; plane < planes; plane++) {
                if ((this.inputs[tile * planes + plane] & 0xffff) === 0) continue;
                const x0 = Math.max(0, Math.floor((x - PADDING) / PAGE_TILES));
                const x1 = Math.min(pagesAcross - 1, Math.floor((x + PADDING) / PAGE_TILES));
                const z0 = Math.max(0, Math.floor((z - PADDING) / PAGE_TILES));
                const z1 = Math.min(pagesAcross - 1, Math.floor((z + PADDING) / PAGE_TILES));
                for (let row = z0; row <= z1; row++) {
                    const start = (plane * pagesAcross + row) * pagesAcross;
                    activePages.fill(1, start + x0, start + x1 + 1);
                }
            }
        }
    }

    private paintPage(plane: number, x: number, z: number, originX: number, originZ: number): void {
        const { tiles, planes, size, pageInputs, pageFloors, pageTiles } = this;
        pageInputs.fill(0);
        pageFloors.fill(0);
        const x0 = Math.max(0, x - PADDING), z0 = Math.max(0, z - PADDING);
        const x1 = Math.min(tiles, x + PAGE_TILES + PADDING), z1 = Math.min(tiles, z + PAGE_TILES + PADDING);
        for (let tz = z0; tz < z1; tz++) {
            let p = (tz - z + PADDING) * pageTiles + x0 - x + PADDING;
            for (let tx = x0; tx < x1; tx++, p++) {
                const tile = tz * tiles + tx;
                pageInputs[p] = this.inputs[tile * planes + plane];
                const state = this.floors[tile] >> plane;
                pageFloors[p] = (state & 1) | ((state >> (planes - 1)) & 2) |
                    (this.floorSteps[tile * planes + plane] << 2);
            }
        }
        const key = `${originX + x}:${originZ + z}:${plane}`;
        const page = this.pages.get(key);
        const width = Math.min(PAGE_TILES, tiles - x), height = Math.min(PAGE_TILES, tiles - z);
        const fineWidth = width * SAMPLE_SCALE, fineHeight = height * SAMPLE_SCALE;
        if (page && page.field.length === fineWidth * fineHeight &&
            pageInputs.every((value, i) => value === page.inputs[i] && pageFloors[i] === page.floors[i])) {
            for (let row = 0; row < fineHeight; row++) {
                const start = ((z * SAMPLE_SCALE + row) * size + x * SAMPLE_SCALE) * planes + plane;
                for (let col = 0; col < fineWidth; col++) this.data[start + col * planes] = page.field[row * fineWidth + col];
            }
            for (let row = 0; row < height; row++) {
                const start = ((z + row) * tiles + x) * planes + plane;
                for (let col = 0; col < width; col++) this.hard[start + col * planes] = page.hard[row * width + col];
            }
            return;
        }
        this.buildPlane(plane, x0 * SAMPLE_SCALE, z0 * SAMPLE_SCALE, x1 * SAMPLE_SCALE, z1 * SAMPLE_SCALE,
            x * SAMPLE_SCALE, z * SAMPLE_SCALE, fineWidth, fineHeight);
        const field = new Uint8Array(fineWidth * fineHeight);
        const hard = new Uint16Array(width * height);
        for (let row = 0; row < fineHeight; row++) {
            const start = ((z * SAMPLE_SCALE + row) * size + x * SAMPLE_SCALE) * planes + plane;
            for (let col = 0; col < fineWidth; col++) field[row * fineWidth + col] = this.data[start + col * planes];
        }
        for (let row = 0; row < height; row++) {
            const start = ((z + row) * tiles + x) * planes + plane;
            for (let col = 0; col < width; col++) hard[row * width + col] = this.hard[start + col * planes];
        }
        this.pages.delete(key);
        this.pages.set(key, { inputs: pageInputs.slice(), floors: pageFloors.slice(), field, hard });
        if (this.pages.size > MAX_PAGES) this.pages.delete(this.pages.keys().next().value!);
    }

    private buildPlane(plane: number, west: number, south: number, east: number, north: number,
        fromX: number, fromZ: number, width: number, height: number): void {
        const { tiles, size, planes, samples, distance, blockedEdges } = this;
        for (let z = Math.max(0, south - 1); z < Math.min(size, north + 1); z++) {
            const first = z * size + Math.max(0, west - 1);
            const last = z * size + Math.min(size, east + 1);
            samples.fill(0, first, last);
            distance.fill(DISTANCE_LIMIT, first, last);
            blockedEdges.fill(0, first, last);
        }
        for (let z = south; z < north; z += SAMPLE_SCALE) {
            for (let x = west; x < east; x += SAMPLE_SCALE) {
                const tile = (z / SAMPLE_SCALE) * tiles + x / SAMPLE_SCALE;
                if ((this.floors[tile] & (1 << plane)) === 0) continue;
                const input = this.inputs[tile * planes + plane];
                const steps = this.floorSteps[tile * planes + plane];
                const indoor = (this.floors[tile] & (1 << (plane + planes))) !== 0;
                for (let row = 0; row < SAMPLE_SCALE; row++) {
                    const start = (z + row) * size + x;
                    for (let col = 0; col < SAMPLE_SCALE; col++) {
                        const bit = 1 << (row * SAMPLE_SCALE + col);
                        const state = (input & bit) === 0 ? OPEN : indoor ? INDOOR : EAVE;
                        samples[start + col] = state | ((input & (bit << 16)) !== 0 ? WALL : 0);
                        if (steps === 0) continue;
                        if (col === 0 && (steps & (1 << row))) blockedEdges[start] |= WEST_EDGE;
                        if (row === 0 && (steps & (1 << (SAMPLE_SCALE + col)))) blockedEdges[start + col] |= SOUTH_EDGE;
                    }
                }
            }
        }

        const connected = (i: number, step: number) =>
            (blockedEdges[step > 0 ? i + step : i] & (Math.abs(step) === 1 ? WEST_EDGE : SOUTH_EDGE)) === 0;
        const neighbor = (i: number, step: number) => connected(i, step) ? samples[i + step] : 0;
        const diagonal = (i: number, x: number, z: number, state: number) => samples[i + x + z] === state &&
            ((neighbor(i, x) === state && connected(i + x, z)) || (neighbor(i, z) === state && connected(i + z, x)));

        for (let z = Math.max(south, 1); z < Math.min(north, size - 1); z++) {
            for (let x = Math.max(west, 1); x < Math.min(east, size - 1); x++) {
                const i = z * size + x;
                const sample = samples[i];
                const left = neighbor(i, -1), right = neighbor(i, 1), near = neighbor(i, -size), far = neighbor(i, size);
                if (sample === EAVE && (left === OPEN || right === OPEN || near === OPEN || far === OPEN)) distance[i] = 1;
                if (sample === OPEN && ((left === EAVE || left === INDOOR) || (right === EAVE || right === INDOOR) ||
                    (near === EAVE || near === INDOOR) || (far === EAVE || far === INDOOR))) distance[i] = 1;
            }
        }

        // Stepping around an enclosed wall cannot make the room share the street's drift.
        for (const stride of [1, -1]) {
            const startZ = stride > 0 ? Math.max(south, 1) : Math.min(north, size - 1) - 1;
            const startX = stride > 0 ? Math.max(west, 1) : Math.min(east, size - 1) - 1;
            const endZ = stride > 0 ? Math.min(north, size - 1) : Math.max(south, 1) - 1;
            const endX = stride > 0 ? Math.min(east, size - 1) : Math.max(west, 1) - 1;
            const rowStep = stride * size;
            for (let z = startZ; z !== endZ; z += stride) {
                for (let x = startX; x !== endX; x += stride) {
                    const i = z * size + x, state = samples[i];
                    if (state !== OPEN && state !== EAVE) continue;
                    let best = distance[i];
                    if (neighbor(i, -stride) === state) best = Math.min(best, distance[i - stride] + 2);
                    if (neighbor(i, -rowStep) === state) best = Math.min(best, distance[i - rowStep] + 2);
                    if (diagonal(i, -stride, -rowStep, state)) {
                        best = Math.min(best, distance[i - rowStep - stride] + 3);
                    }
                    if (diagonal(i, stride, -rowStep, state)) {
                        best = Math.min(best, distance[i - rowStep + stride] + 3);
                    }
                    distance[i] = best;
                }
            }
        }

        for (let z = Math.max(south, 1); z < Math.min(north, size - 1); z++) {
            for (let x = Math.max(west, 1); x < Math.min(east, size - 1); x++) {
                const i = z * size + x;
                if (samples[i] !== (WALL | EAVE)) continue;
                // A solid boundary never carries a path. Its outer surface may meet an eave.
                const left = neighbor(i, -1), right = neighbor(i, 1), near = neighbor(i, -size), far = neighbor(i, size);
                if (left === OPEN || right === OPEN || near === OPEN || far === OPEN) {
                    distance[i] = 1;
                    continue;
                }
                if (left === EAVE) distance[i] = Math.min(distance[i], distance[i - 1] + 2);
                if (right === EAVE) distance[i] = Math.min(distance[i], distance[i + 1] + 2);
                if (near === EAVE) distance[i] = Math.min(distance[i], distance[i - size] + 2);
                if (far === EAVE) distance[i] = Math.min(distance[i], distance[i + size] + 2);
            }
        }

        const isDry = (index: number) => {
            const state = samples[index] & ~WALL;
            return state === INDOOR || (state === EAVE && distance[index] === DISTANCE_LIMIT);
        };
        for (let z = fromZ; z < fromZ + height; z++) {
            for (let x = fromX; x < fromX + width; x++) {
                if (!isDry(z * size + x)) continue;
                const tile = Math.floor(z / SAMPLE_SCALE) * tiles + Math.floor(x / SAMPLE_SCALE);
                this.hard[tile * planes + plane] |= 1 << ((z % SAMPLE_SCALE) * SAMPLE_SCALE + x % SAMPLE_SCALE);
            }
        }

        const encode = (index: number) => {
            const state = samples[index] & ~WALL;
            if (state === OPEN) return 128 + distance[index] * (127 / DISTANCE_LIMIT);
            return state === EAVE ? 128 - distance[index] * (128 / DISTANCE_LIMIT) : 0;
        };
        for (let z = fromZ; z < fromZ + height; z++) {
            const previousRow = z > south ? size : 0;
            for (let x = fromX; x < fromX + width; x++) {
                const i = z * size + x;
                const previousColumn = x > west ? 1 : 0;
                // These texels sit at cell corners. Pin every corner of a dry cell
                // so filtering stays dry throughout it and fades on the open side.
                if (isDry(i) || isDry(i - previousColumn) || isDry(i - previousRow) ||
                    isDry(i - previousRow - previousColumn)) {
                    this.data[i * planes + plane] = 0;
                    continue;
                }
                let total = 0, count = 0;
                for (let row = 0; row <= previousRow; row += size) {
                    for (let column = 0; column <= previousColumn; column++) {
                        const index = i - row - column;
                        if (samples[index] === 0) continue;
                        if (row === 0 && column !== 0 && !connected(i, -1)) continue;
                        if (column === 0 && row !== 0 && !connected(i, -size)) continue;
                        if (row !== 0 && column !== 0 && !(connected(i, -1) && connected(i - 1, -size)) &&
                            !(connected(i, -size) && connected(i - size, -1))) continue;
                        total += encode(index);
                        count++;
                    }
                }
                if (count > 0) this.data[i * planes + plane] = Math.round(total / count);
            }
        }
    }
}
