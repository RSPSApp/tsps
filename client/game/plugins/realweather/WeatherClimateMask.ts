import { climateAt, regionAllowsWeather, sourceWeatherPosition, squareClimateAt,
    type ClimateProfile, type WeatherLocationHost } from "./WeatherClimate";
import { DEPOSIT_ALL, DEPOSIT_SAND, DEPOSIT_SNOW } from "./WeatherGroundHistory";

export const WEATHER_CLIMATE_RADIUS = 384;
// One more corner than tiles, with an extra column to align RG8 rows on WebGL.
export const WEATHER_CLIMATE_SIZE = WEATHER_CLIMATE_RADIUS * 2 + 2;
export const WEATHER_CLIMATE_CHANNELS = 2;

export enum WeatherClimateMode {
    Unrestricted,
    Regional,
    Instance,
}

const SQUARE_SIZE = 64;
const MAX_CACHED_SQUARES = 256;
const SNOW_FADE_TILES = 20;
const SAND_FADE_TILES = 10;
const AXIAL_COST = 5;
const DIAGONAL_COST = 7;

function depositEligibility(name: ClimateProfile["name"]): number {
    return (regionAllowsWeather(name, "Snow") ? DEPOSIT_SNOW : 0) |
        (regionAllowsWeather(name, "Sandstorm") ? DEPOSIT_SAND : 0);
}

export function climateEligibility(x: number, z: number): number {
    return depositEligibility(climateAt("", x, z).name);
}

const uniformSquares = Array.from({ length: DEPOSIT_ALL + 1 }, (_, mask) => {
    const data = new Uint8Array(SQUARE_SIZE ** 2 * WEATHER_CLIMATE_CHANNELS);
    for (let i = 0; i < data.length; i += WEATHER_CLIMATE_CHANNELS) {
        data[i] = (mask & DEPOSIT_SNOW) !== 0 ? 255 : 0;
        data[i + 1] = (mask & DEPOSIT_SAND) !== 0 ? 255 : 0;
    }
    return data;
});

type EligibilityAt = (x: number, z: number) => number;

/** Distances at tile corners. All four corners of a prohibited tile are zero, even after filtering. */
function cornerDistances(x: number, z: number, size: number, eligibilityAt: EligibilityAt): Uint8Array {
    const padding = SNOW_FADE_TILES;
    const extent = size + 2 * padding;
    const tileStride = extent + 1;
    const tiles = new Uint8Array(tileStride ** 2);
    for (let row = 0; row < tileStride; row++) {
        for (let col = 0; col < tileStride; col++) {
            tiles[row * tileStride + col] = eligibilityAt(x + col - padding - 1, z + row - padding - 1);
        }
    }
    const corners = new Uint8Array(extent ** 2);
    let anyAllowed = 0, allAllowed = DEPOSIT_ALL;
    for (let row = 0; row < extent; row++) {
        for (let col = 0; col < extent; col++) {
            const tile = row * tileStride + col;
            const mask = tiles[tile] & tiles[tile + 1] & tiles[tile + tileStride] & tiles[tile + tileStride + 1];
            corners[row * extent + col] = mask;
            anyAllowed |= mask;
            allAllowed &= mask;
        }
    }

    const data = new Uint8Array(size ** 2 * WEATHER_CLIMATE_CHANNELS);
    const distance = new Uint8Array(corners.length);
    for (let channel = 0; channel < WEATHER_CLIMATE_CHANNELS; channel++) {
        const bit = channel === 0 ? DEPOSIT_SNOW : DEPOSIT_SAND;
        if ((anyAllowed & bit) === 0) continue;
        if ((allAllowed & bit) !== 0) {
            for (let i = channel; i < data.length; i += WEATHER_CLIMATE_CHANNELS) data[i] = 255;
            continue;
        }
        const maxDistance = AXIAL_COST * (channel === 0 ? SNOW_FADE_TILES : SAND_FADE_TILES);
        for (let i = 0; i < corners.length; i++) distance[i] = (corners[i] & bit) !== 0 ? maxDistance : 0;

        // Two passes propagate distance to the nearest prohibited corner, including diagonals.
        for (let row = 1; row < extent - 1; row++) {
            for (let col = 1; col < extent - 1; col++) {
                const i = row * extent + col;
                distance[i] = Math.min(distance[i], distance[i - 1] + AXIAL_COST, distance[i - extent] + AXIAL_COST,
                    distance[i - extent - 1] + DIAGONAL_COST, distance[i - extent + 1] + DIAGONAL_COST);
            }
        }
        for (let row = extent - 2; row > 0; row--) {
            for (let col = extent - 2; col > 0; col--) {
                const i = row * extent + col;
                distance[i] = Math.min(distance[i], distance[i + 1] + AXIAL_COST, distance[i + extent] + AXIAL_COST,
                    distance[i + extent - 1] + DIAGONAL_COST, distance[i + extent + 1] + DIAGONAL_COST);
            }
        }
        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                const sample = distance[(row + padding) * extent + col + padding];
                data[(row * size + col) * WEATHER_CLIMATE_CHANNELS + channel] = Math.round(sample * 255 / maxDistance);
            }
        }
    }
    return data;
}

/** One world-space distance field shared by local deposits and distant snow. */
export class WeatherClimateMask {
    readonly data = new Uint8Array(WEATHER_CLIMATE_SIZE ** 2 * WEATHER_CLIMATE_CHANNELS);
    mode = WeatherClimateMode.Unrestricted;
    revision = 0;
    private x = NaN;
    private z = NaN;
    private instance?: WeatherLocationHost["instanceTemplateChunks"];
    private instanceX?: number;
    private instanceZ?: number;
    private plane = -1;
    private readonly squares = new Map<string, Uint8Array>();

    update(host: WeatherLocationHost, x: number, z: number, nearSize: number, regionalLogic: boolean, plane: number): void {
        const mode = regionalLogic
            ? host.instanceActive ? WeatherClimateMode.Instance : WeatherClimateMode.Regional
            : WeatherClimateMode.Unrestricted;
        const instance = host.instanceTemplateChunks;
        const instanceChanged = mode === WeatherClimateMode.Instance && (this.instance !== instance ||
            this.instanceX !== host.instanceRegionX || this.instanceZ !== host.instanceRegionY || this.plane !== plane);
        if (mode === this.mode && x === this.x && z === this.z && !instanceChanged) return;
        this.mode = mode;
        this.x = x;
        this.z = z;
        if (mode === WeatherClimateMode.Unrestricted) return;

        const offset = WEATHER_CLIMATE_RADIUS - nearSize / 2;
        if (mode === WeatherClimateMode.Instance) {
            this.instance = instance;
            this.instanceX = host.instanceRegionX;
            this.instanceZ = host.instanceRegionY;
            this.plane = plane;
            const size = nearSize + 1;
            const data = cornerDistances(x, z, size, (worldX, worldZ) => {
                const [sourceX, sourceZ] = sourceWeatherPosition(host, worldX, worldZ, plane);
                return climateEligibility(sourceX, sourceZ);
            });
            for (let row = 0; row < size; row++) {
                this.data.set(data.subarray(row * size * WEATHER_CLIMATE_CHANNELS, (row + 1) * size * WEATHER_CLIMATE_CHANNELS),
                    ((row + offset) * WEATHER_CLIMATE_SIZE + offset) * WEATHER_CLIMATE_CHANNELS);
            }
        } else {
            this.copyWorldSquares(x - offset, z - offset);
        }
        this.revision++;
    }

    private copyWorldSquares(x: number, z: number): void {
        const endX = x + WEATHER_CLIMATE_RADIUS * 2 + 1;
        const endZ = z + WEATHER_CLIMATE_RADIUS * 2 + 1;
        for (let squareZ = Math.floor(z / SQUARE_SIZE) * SQUARE_SIZE; squareZ < endZ; squareZ += SQUARE_SIZE) {
            for (let squareX = Math.floor(x / SQUARE_SIZE) * SQUARE_SIZE; squareX < endX; squareX += SQUARE_SIZE) {
                const square = this.worldSquare(squareX, squareZ);
                const startX = Math.max(x, squareX);
                const stopX = Math.min(endX, squareX + SQUARE_SIZE);
                for (let row = Math.max(z, squareZ); row < Math.min(endZ, squareZ + SQUARE_SIZE); row++) {
                    const start = ((row - squareZ) * SQUARE_SIZE + startX - squareX) * WEATHER_CLIMATE_CHANNELS;
                    this.data.set(square.subarray(start, start + (stopX - startX) * WEATHER_CLIMATE_CHANNELS),
                        ((row - z) * WEATHER_CLIMATE_SIZE + startX - x) * WEATHER_CLIMATE_CHANNELS);
                }
            }
        }
    }

    private worldSquare(x: number, z: number): Uint8Array {
        const key = `${x}:${z}`;
        const cached = this.squares.get(key);
        if (cached) return cached;
        if (this.squares.size >= MAX_CACHED_SQUARES) this.squares.delete(this.squares.keys().next().value!);
        const profile = squareClimateAt(x, z);
        const mask = profile ? depositEligibility(profile.name) : undefined;
        const uniform = [-SQUARE_SIZE, 0, SQUARE_SIZE].every(dz =>
            [-SQUARE_SIZE, 0, SQUARE_SIZE].every(dx => {
                const neighbor = squareClimateAt(x + dx, z + dz);
                return neighbor && depositEligibility(neighbor.name) === mask;
            }));
        const data = uniform && mask !== undefined ? uniformSquares[mask] : cornerDistances(x, z, SQUARE_SIZE, climateEligibility);
        this.squares.set(key, data);
        return data;
    }
}
