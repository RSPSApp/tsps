import { parseScriptFromBytes, type Script } from "../../../../rs/cs2/Script";
import type { VisualFileReader } from "../../../../common/cache/VisualFile";
import type { Camera } from "../../../Camera";
import type { MapFileIndex } from "../../../../rs/map/MapFileIndex";

export type HdpsLoginKnot = readonly [number, number, number, number];
export type HdpsLoginNpc = readonly [typeId: number, x: number, z: number, plane: number, direction: number, radius?: number];
export interface HdpsLoginTrack {
    id: number;
    center: readonly [number, number, number];
    fadeColor: number;
    paths: [HdpsLoginKnot[], HdpsLoginKnot[]];
    speeds: Array<readonly [number, number]>;
    npcs?: readonly HdpsLoginNpc[];
}

function intTuple(value: unknown, length: number): boolean {
    return Array.isArray(value) && value.length === length && value.every(Number.isSafeInteger);
}

function validNpcs(value: unknown): boolean {
    if (value === undefined) return true;
    if (!Array.isArray(value) || value.length > 128) return false;
    return value.every(npc => {
        if (!intTuple(npc, 5)) return false;
        const [id, x, z, plane, direction] = npc;
        return id >= 0 && id <= 65535 && x >= 0 && x <= 16383 && z >= 0 && z <= 16383 &&
            plane >= 0 && plane <= 3 && direction >= -1 && direction <= 7;
    });
}

export function parseHdpsLoginScenes(text: string): HdpsLoginTrack[] {
    const source = JSON.parse(text);
    if (source?.format !== 1 || !Array.isArray(source.tracks) || source.tracks.length > 44) {
        throw new Error("Invalid HDPS login scene format");
    }
    const ids = new Set<number>();
    for (const row of source.tracks) {
        if (!row || !Number.isSafeInteger(row.id) || row.id < 1 || row.id > 44 || ids.has(row.id) ||
            !intTuple(row.center, 3) || row.center[0] !== 0 ||
            row.center.slice(1).some((value: number) => value < 0 || value > 16383) ||
            !Number.isSafeInteger(row.fadeColor) || row.fadeColor < 0 || row.fadeColor > 0xffffff || !validNpcs(row.npcs) ||
            !Array.isArray(row.speeds) || !row.speeds.length || row.speeds.length > 1023 ||
            row.speeds.some((speed: unknown) => !intTuple(speed, 2) ||
                (speed as number[]).some(value => value <= 0 || value > 65535)) ||
            !Array.isArray(row.paths) || row.paths.length !== 2 || row.paths.some((path: unknown) =>
                !Array.isArray(path) || path.length !== (row.speeds.length + 1) * 2 ||
                path.some(knot => !intTuple(knot, 4) || [knot[0], knot[2]].some(value =>
                    value < 0 || value > 16383 * 128 || value % 128 !== 0)))) {
            throw new Error("Invalid HDPS login scene track");
        }
        ids.add(row.id);
    }
    return source.tracks;
}

function constants(script: Script, at: number, count: number): number[] {
    if (at < count) throw new Error("Missing native login camera constants");
    const values: number[] = [];
    for (let i = at - count; i < at; i++) {
        if (script.instructions[i] !== 0) throw new Error("Dynamic native login camera data is unsupported");
        values.push(script.intOperands[i]);
    }
    return values;
}

function track(script: Script): HdpsLoginTrack | undefined {
    if (!script.instructions.includes(5405) || !script.instructions.includes(5406)) return undefined;
    const paths: [HdpsLoginKnot[], HdpsLoginKnot[]] = [[], []];
    const speeds: Array<readonly [number, number]> = [];
    let center: HdpsLoginTrack["center"] | undefined, fadeColor = 0;
    const unpack = (packed: number): [number, number, number] => [packed >>> 28, (packed >>> 14) & 16383, packed & 16383];
    for (let pc = 0; pc < script.instructions.length; pc++) {
        const opcode = script.instructions[pc];
        if (opcode === 5405) {
            const [path, pairs] = constants(script, pc, 2);
            if ((path !== 0 && path !== 1) || pairs < 2 || pairs > 1024) throw new Error("Invalid native login path size");
            paths[path].length = pairs * 2;
        } else if (opcode === 5406) {
            const [path, pair, p0, h0, p1, h1, extra] = constants(script, pc, 7);
            if ((path !== 0 && path !== 1) || pair < 0 || pair * 2 + 1 >= paths[path].length) throw new Error("Invalid native login path knot");
            const a = unpack(p0), b = unpack(p1);
            paths[path][pair * 2] = [a[1] * 128, h0, a[2] * 128, extra];
            paths[path][pair * 2 + 1] = [b[1] * 128, h1, b[2] * 128, extra];
        } else if (opcode === 40 && script.intOperands[pc] === 1899) {
            const [segment, start, end] = constants(script, pc, 3);
            if (segment < 0 || segment > 1024 || start <= 0 || end <= 0) throw new Error("Invalid native login camera speed");
            speeds[segment] = [start, end];
        } else if (opcode === 21 && pc >= 2 && script.instructions[pc - 1] === 0 && script.instructions[pc - 2] === 0) {
            const [packed, color] = constants(script, pc, 2);
            if (packed !== -1) { center = unpack(packed); fadeColor = color; }
        }
    }
    if (!center || paths[0].length !== paths[1].length || speeds.length !== paths[0].length / 2 - 1 ||
        paths.some(path => Array.from(path).some(knot => !knot)) || Array.from(speeds).some(speed => !speed)) {
        throw new Error("Incomplete native login camera track");
    }
    return { id: script.id, center, fadeColor, paths, speeds };
}

/** Read native script1239's scene dispatch and its called scripts from the mounted cache. */
export function loadHdpsLoginTracks(read: VisualFileReader): HdpsLoginTrack[] {
    const script = (id: number) => parseScriptFromBytes(id, read({ cache: "hdps", index: 12, archive: id, file: 0 }),
        { clientScriptLongCounts: false, if3ModelIdBytes: 2 });
    const dispatcher = script(1239), ids: number[] = [];
    const switchPc = dispatcher.instructions.indexOf(51);
    const cases = switchPc < 0 ? undefined : dispatcher.switches?.[dispatcher.intOperands[switchPc]];
    if (!cases) throw new Error("Native login scene dispatcher is unavailable");
    for (const [, offset] of Array.from(cases).filter(([scene]) => scene > 0).sort(([a], [b]) => a - b)) {
        const pc = switchPc + 1 + offset;
        if (dispatcher.instructions[pc] !== 33 || dispatcher.intOperands[pc] !== 0 || dispatcher.instructions[pc + 1] !== 40) {
            throw new Error("Unsupported native login scene dispatch");
        }
        ids.push(dispatcher.intOperands[pc + 1]);
    }
    const tracks = ids.map(id => track(script(id))).filter((value): value is HdpsLoginTrack => !!value);
    if (!tracks.length || tracks.length !== ids.length) throw new Error("Native login scene paths are unavailable");
    return tracks;
}

/** Native c.Z cubic, whose final tangent control is reflected around P2. */
export function hdpsLoginSpline(path: readonly HdpsLoginKnot[], segment: number, progress: number): [number, number, number] {
    const at = segment * 2, t = progress / 65535;
    return [0, 1, 2].map(axis => {
        const p0 = path[at][axis], p1 = path[at + 1][axis], p2 = path[at + 2][axis], p3 = path[at + 3][axis];
        return p0 + t * (3 * (p1 - p0) + t * (3 * (2 * p2 - p3 + p0 - 2 * p1) + t * (3 * p1 - 5 * p2 + 3 * p3 - p0)));
    }) as [number, number, number];
}

/** Reject desktop paths through terrain that the browser's active cache cannot load. */
export function playableHdpsLoginTracks(tracks: readonly HdpsLoginTrack[], maps: Pick<MapFileIndex, "getTerrainArchiveId">): HdpsLoginTrack[] {
    const terrain = new Map<string, boolean>();
    const hasTerrain = (x: number, z: number) => {
        const mapX = Math.floor(x / (128 * 64)), mapZ = Math.floor(z / (128 * 64));
        const key = `${mapX},${mapZ}`;
        let available = terrain.get(key);
        if (available === undefined) {
            available = mapX >= 0 && mapZ >= 0 && maps.getTerrainArchiveId(mapX, mapZ) >= 0;
            terrain.set(key, available);
        }
        return available;
    };
    return tracks.filter(track => {
        if (!hasTerrain(track.center[1] * 128, track.center[2] * 128)) return false;
        for (let segment = 0; segment < track.speeds.length; segment++) {
            for (let sample = 0; sample <= 16; sample++) {
                const [x, , z] = hdpsLoginSpline(track.paths[0], segment, sample * 65535 / 16);
                if (!hasTerrain(x, z)) return false;
            }
        }
        return true;
    });
}

export class HdpsLoginCamera {
    private trackIndex: number;
    private readonly intro: number[] = [];
    private segment = 0;
    private progress = 0;
    private phase: "initial" | "opening" | "playing" | "closing" | "waiting" = "initial";
    private waitTicks = 60;
    coverOpacity = 1;
    get currentTrack(): HdpsLoginTrack { return this.tracks[this.trackIndex]; }
    get fadeColor(): number { return this.currentTrack.fadeColor; }
    constructor(readonly tracks: readonly HdpsLoginTrack[], random = Math.random(), private readonly source: "cache" | "desktop" = "cache") {
        if (source === "desktop") {
            // The desktop rL selector shuffles its Varrock and Falador openers before the regular rotation.
            this.intro = (random < 0.5 ? [9, 12] : [12, 9]).map(id => tracks.findIndex(track => track.id === id)).filter(index => index >= 0);
        }
        this.trackIndex = this.intro.shift() ?? Math.min(tracks.length - 1, Math.max(0, Math.floor(random * tracks.length)));
    }

    private nextTrackIndex(): number {
        const intro = this.intro.shift();
        if (intro !== undefined) return intro;
        if (this.source === "desktop" && this.tracks.length > 1) {
            const random = Math.floor(Math.random() * (this.tracks.length - 1));
            return random < this.trackIndex ? random : random + 1;
        }
        return (this.trackIndex + 1) % this.tracks.length;
    }
    update(camera: Camera, deltaMs: number): void {
        const source = this.currentTrack;
        const position = hdpsLoginSpline(source.paths[0], this.segment, this.progress);
        const target = hdpsLoginSpline(source.paths[1], this.segment, this.progress);
        const dx = target[0] - position[0], dy = position[1] - target[1], dz = target[2] - position[2];
        camera.snapToPosition(position[0] / 128, -position[1] / 128, position[2] / 128);
        // The browser's yaw sign differs from the native renderer. Both aim at the same target.
        camera.snapToYaw(Math.atan2(dx, dz) * 2048 / (Math.PI * 2));
        camera.setViewPitchOverride(Math.atan2(dy, Math.hypot(dx, dz)) * 2048 / (Math.PI * 2));
        const ticks = Math.max(0, deltaMs) / 20;
        // Native1887 waits60ticks initially;1249 waits30 between scene changes.
        if (this.phase === "initial" || this.phase === "waiting") {
            this.waitTicks -= ticks;
            if (this.waitTicks > 0) return;
            if (this.phase === "waiting") { this.trackIndex = this.nextTrackIndex(); this.segment = 0; this.progress = 0; }
            this.phase = "opening";
            return;
        }
        // Scripts1252/1253 change an8-bit cover by floor(255/30)=8 per50Hz tick.
        const fadeStep = Math.floor(255 / 30) * ticks / 255;
        if (this.phase === "closing") {
            this.coverOpacity = Math.min(1, this.coverOpacity + fadeStep);
            if (this.coverOpacity === 1) { this.phase = "waiting"; this.waitTicks = 30; }
            return;
        }
        if (this.phase === "opening") {
            this.coverOpacity = Math.max(0, this.coverOpacity - fadeStep);
            if (this.coverOpacity === 0) this.phase = "playing";
        }
        const [start, end] = source.speeds[this.segment];
        this.progress = Math.min(65535, this.progress + (start + this.progress * (end - start) / 65535) * ticks);
        if (this.progress === 65535) {
            this.progress = 0;
            if (++this.segment >= source.speeds.length) {
                this.segment = source.speeds.length - 1; this.progress = 65535; this.phase = "closing";
            }
        }
    }
}
