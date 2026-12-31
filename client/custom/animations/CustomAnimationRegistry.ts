import { decodeArchivedType } from "../../rs/config/ArchivedTypeLoader";
import type { CacheInfo } from "../../rs/cache/CacheInfo";
import type { Type } from "../../rs/config/Type";
import type { TypeConstructor, TypeLoader } from "../../rs/config/TypeLoader";

/**
 * Custom animations and graphics from the server (`customAnimations` dataset, from
 * the cache editor's animation and graphic assets). An animation is a sequence definition plus its
 * frames, in a frame group of its own; a graphic is a spot animation definition plus its model.
 * Definitions are in the cache's own encoding. Frames use the cache's frame maps, or frame maps of
 * the animation's own (`framemaps`, id -> bytes), which the cache doesn't have.
 */
export type CustomAnimationRow =
    | {
        kind: "seq"; id: number; name: string; data: string; group: number; frames: Record<string, string>;
        framemaps?: Record<string, string>;
        /** A skeletal animation: `frames` are the pieces, in order, of its one keyframe file. */
        skeletal?: boolean;
        /**
         * How many rows the animation is, when it is too big for one content packet: this one, then
         * "frames" rows 1 .. parts - 1 with the rest of its frames.
         */
        parts?: number;
    }
    /** More frames of a split animation: part `part` of its seq row's `parts`. */
    | { kind: "frames"; id: number; group: number; part: number; frames: Record<string, string> }
    | { kind: "spotanim"; id: number; name: string; data: string; model?: { id: number; data: string } }
    /** Clears every animation and graphic: the first row of the set the server sends at login. */
    | { kind: "reset" };

type SeqRow = Extract<CustomAnimationRow, { kind: "seq" }>;

/** The most rows one animation is split into (the server's MAX_PARTS). */
const MAX_PARTS = 64;

const seqs = new Map<number, string>();
const spotanims = new Map<number, string>();
const frameGroups = new Map<number, Map<number, Int8Array>>();
const frameMaps = new Map<number, Int8Array>();
/** Skeletal animations' keyframe files, by group. */
const keyframes = new Map<number, Int8Array>();
const models = new Map<number, Int8Array>();
/** The registered rows by kind and id, to send the render workers again (rows()). */
const registered = new Map<string, CustomAnimationRow>();
/**
 * Split animations still arriving, by id: the seq row with every frame so far, and the parts seen.
 * One is installed, as a single row, once all its parts are here.
 */
const pending = new Map<number, { row: SeqRow; parts: Set<number> }>();

function frameRecord(frames: unknown): frames is Record<string, string> {
    return !!frames && typeof frames === "object" && Object.values(frames).every((data) => typeof data === "string");
}

function bytes(base64: string): Int8Array {
    const decoded = atob(base64);
    return Int8Array.from(decoded, (byte) => byte.charCodeAt(0));
}

/** The pieces of a file (piece number -> bytes) as one file. */
function joinPieces(pieces: ReadonlyMap<number, Int8Array>): Int8Array {
    const parts: Int8Array[] = [];
    for (let piece = 0; piece < pieces.size; piece++) {
        const part = pieces.get(piece);
        if (!part) throw new Error("Invalid custom animation keyframes");
        parts.push(part);
    }
    if (!parts.length) throw new Error("Invalid custom animation keyframes");
    const whole = new Int8Array(parts.reduce((size, part) => size + part.length, 0));
    let at = 0;
    for (const part of parts) {
        whole.set(part, at);
        at += part.length;
    }
    return whole;
}

function validId(id: unknown, max: number): id is number {
    return Number.isInteger(id) && (id as number) >= 0 && (id as number) <= max;
}

export const CustomAnimationRegistry = {
    revision: 0,
    /**
     * One animation or graphic. A "reset" row (or an empty dataset, from older servers) clears them
     * all: the server sends the whole set in one dataset, starting with a reset.
     */
    register(row: CustomAnimationRow): void {
        if (row?.kind === "reset") {
            this.clear();
            return;
        }
        if (row?.kind === "frames") {
            this.addFrames(row);
            return;
        }
        if (!row || typeof row.data !== "string" || !validId(row.id, 0xfffe)) throw new Error("Invalid custom animation");
        if (row.kind === "seq") {
            // Frame ids are group << 16 | file in a signed int: groups stay below 32768.
            if (!validId(row.group, 0x7fff) || !row.frames || typeof row.frames !== "object") throw new Error("Invalid custom animation frames");
            if (row.parts !== undefined && row.parts !== 1) {
                if (!Number.isInteger(row.parts) || row.parts < 1 || row.parts > MAX_PARTS || !frameRecord(row.frames)) {
                    throw new Error("Invalid custom animation parts");
                }
                // Nothing is installed (or invalidated) until the last part arrives.
                pending.set(row.id, { row: { ...row, frames: { ...row.frames } }, parts: new Set([0]) });
                return;
            }
            const files = new Map<number, Int8Array>();
            for (const [file, data] of Object.entries(row.frames)) files.set(Number(file), bytes(data));
            // A frame names its frame map in a u16.
            const maps = new Map<number, Int8Array>();
            if (row.framemaps !== undefined) {
                if (!row.framemaps || typeof row.framemaps !== "object") throw new Error("Invalid custom frame maps");
                for (const [id, data] of Object.entries(row.framemaps)) {
                    if (!/^\d+$/.test(id) || !validId(Number(id), 0xffff) || typeof data !== "string") throw new Error("Invalid custom frame map");
                    maps.set(Number(id), bytes(data));
                }
            }
            const joined = row.skeletal ? joinPieces(files) : undefined;
            seqs.set(row.id, row.data);
            if (joined) keyframes.set(row.group, joined);
            else frameGroups.set(row.group, files);
            for (const [id, data] of maps) frameMaps.set(id, data);
        } else if (row.kind === "spotanim") {
            if (row.model) {
                if (!validId(row.model.id, 0x7fffffff) || row.model.id < 1000000) throw new Error("Invalid custom graphic model");
                models.set(row.model.id, bytes(row.model.data));
            }
            spotanims.set(row.id, row.data);
        } else {
            throw new Error("Unknown custom animation kind");
        }
        registered.set(`${row.kind}:${row.id}`, row);
        this.revision++;
    },
    /** One more part of a split animation; the last one installs it as one whole seq row. */
    addFrames(row: Extract<CustomAnimationRow, { kind: "frames" }>): void {
        const waiting = pending.get(row?.id);
        const parts = waiting?.row.parts ?? 0;
        if (!waiting || row.group !== waiting.row.group || !frameRecord(row.frames)
            || !Number.isInteger(row.part) || row.part < 1 || row.part >= parts || waiting.parts.has(row.part)) {
            throw new Error("Invalid custom animation part");
        }
        Object.assign(waiting.row.frames, row.frames);
        waiting.parts.add(row.part);
        if (waiting.parts.size < parts) return;
        pending.delete(row.id);
        const { parts: _parts, ...whole } = waiting.row;
        this.register(whole);
    },
    clear(): void {
        pending.clear();
        seqs.clear();
        spotanims.clear();
        frameGroups.clear();
        frameMaps.clear();
        keyframes.clear();
        models.clear();
        registered.clear();
        this.revision++;
    },
    /** The whole set as rows (a reset first), as the server sends it: for the render workers. */
    rows(): CustomAnimationRow[] {
        return [{ kind: "reset" }, ...registered.values()];
    },
    seq(id: number): string | undefined { return seqs.get(id); },
    spotanim(id: number): string | undefined { return spotanims.get(id); },
    /** A custom animation's frame files (file id -> frame bytes), by frame group. */
    frameGroup(group: number): ReadonlyMap<number, Int8Array> | undefined { return frameGroups.get(group); },
    /** A custom skeletal animation's keyframe file, by group. */
    keyframes(group: number): Int8Array | undefined { return keyframes.get(group); },
    /** A custom animation's own frame map (skeleton) bytes, by frame map id. */
    frameMap(id: number): Int8Array | undefined { return frameMaps.get(id); },
    model(id: number): Int8Array | undefined { return models.get(id); },
};

/** A type loader answering custom ids (`source(id)`: base64 definition bytes) before the cache. */
export function withCustomTypes<T extends Type>(
    base: TypeLoader<T>,
    constructor: TypeConstructor<T>,
    cacheInfo: CacheInfo,
    source: (id: number) => string | undefined,
): TypeLoader<T> {
    const decoded = new Map<number, { data: string; value: T }>();
    return {
        load(id: number): T {
            const data = source(id);
            if (data === undefined) return base.load(id);
            const cached = decoded.get(id);
            if (cached?.data === data) return cached.value;
            const value = decodeArchivedType(constructor, id, { cacheInfo, dataBase64: data });
            decoded.set(id, { data, value });
            return value;
        },
        getCount: () => base.getCount(),
        clearCache(): void {
            decoded.clear();
            base.clearCache();
        },
    };
}
