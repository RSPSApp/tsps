import { animationPackets } from "./CustomAnimations";

export type RigAnimationRow = {
    kind: "rig";
    id: number;
    frameLengths: number[];
    loop: boolean;
    priority: number;
    channels: { type: number; labels: number[] }[];
    frames: number[][][];
    loopStart?: number;
};

const KEY = "customRigAnimations";
const CHANNEL_TYPES = [0, 1, 2, 3, 5, 7];
let registry = new Map<number, { source: string; row: RigAnimationRow }>();
let packets: ReturnType<typeof animationPackets<typeof KEY, RigAnimationRow>> = [];

function integer(value: number, min: number, max: number): boolean {
    return Number.isInteger(value) && value >= min && value <= max;
}

function boundedArray<T>(values: T[], min: number, max: number, valid: (value: T) => boolean): boolean {
    if (!Array.isArray(values) || values.length < min || values.length > max) return false;
    for (const value of values) {
        if (!valid(value)) return false;
    }
    return true;
}

function validateRow(row: RigAnimationRow, nativeCount: number): void {
    if (!row || row.kind !== "rig" || !integer(row.id, Math.max(50000, nativeCount), 65534) ||
        typeof row.loop !== "boolean" || !integer(row.priority, 0, 10) ||
        !boundedArray(row.channels, 1, 256, channel => !!channel && CHANNEL_TYPES.includes(channel.type) &&
            boundedArray(channel.labels, 0, 256, label => integer(label, 0, 255))) ||
        !boundedArray(row.frameLengths, 1, 240, length => integer(length, 1, 1500)) ||
        row.frameLengths.reduce((total, length) => total + length, 0) > 1500 ||
        !boundedArray(row.frames, row.frameLengths.length, row.frameLengths.length, frame =>
            boundedArray(frame, row.channels.length, row.channels.length, transform =>
                boundedArray(transform, 3, 3, value => integer(value, -32768, 32767)))) ||
        (row.loopStart !== undefined && !integer(row.loopStart, 0, row.frames.length - 1))) {
        throw new Error("Invalid rig animation");
    }
}

/** A source's update is committed only after every row fits both the registry and the wire format. */
export function registerRigAnimations(
    rows: readonly RigAnimationRow[],
    source: string,
    nativeCount: number,
    hasSequence: (id: number) => boolean,
): void {
    if (!Array.isArray(rows) || rows.length > 288 || typeof source !== "string" || !source) {
        throw new Error("Invalid rig animation source");
    }
    const next = new Map([...registry].filter(([, entry]) => entry.source !== source));
    for (const row of rows) {
        validateRow(row, nativeCount);
        if (next.has(row.id) || hasSequence(row.id)) throw new Error(`Rig animation ${row.id} already has a sequence`);
        next.set(row.id, { source, row: structuredClone(row) });
    }
    const nextPackets = next.size ? animationPackets(KEY, [...next.values()].map(entry => entry.row)) : [];
    registry = next;
    packets = nextPackets;
}

export const rigAnimation = (id: number): RigAnimationRow | undefined => registry.get(id)?.row;
export const rigAnimationPackets = () => packets;
