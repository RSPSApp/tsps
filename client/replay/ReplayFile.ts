import { decompress } from "fzstd";

/** Something an event points out in the world, or in the interface of the player the event is about. An NPC's `id` is its number in the server's world; without one it is the nearest of that name. */
export type ReplayHighlight =
    | { kind: "npc"; name: string; id?: number; x?: number; y?: number }
    | { kind: "player"; name: string; x?: number; y?: number }
    | { kind: "object"; id: number; name?: string; x: number; y: number; level?: number }
    | { kind: "tile"; x: number; y: number; level?: number }
    /** `id` is the component (group << 16 | component), `child` its slot. With `item` instead of a slot: every slot with that item. */
    | { kind: "interface"; id: number; name: string; child?: number; item?: number };

/** A moment marked on the timeline, by the agent (its MCP's `replay_event`) or by the person watching. */
export type ReplayEvent = {
    /** Its number for good, whatever else comes or goes. */
    id: number;
    /** Tick since the recording began. */
    at: number;
    text: string;
    by: "agent" | "person";
    /** Who was followed, or whom it is about, and where they stood. */
    player?: string;
    x?: number;
    y?: number;
    level?: number;
    highlights?: ReplayHighlight[];
};

/** What the list shows of a replay, saved or being recorded; the file's header holds this and where its parts are. */
export type ReplayInfo = {
    format: number;
    name: string;
    /** The recorded players, in the order of their streams. More can come while it is recorded. */
    players: string[];
    /** Everyone in the world was recorded. */
    world: boolean;
    /** This part of the world was recorded, and whoever was in it. */
    area?: { fromX: number; fromY: number; toX: number; toY: number; level?: number };
    /** There is one more stream than the players': the area itself, with nobody watching. */
    overview?: boolean;
    /** Where the recorded players stood is in it, for the map. */
    positions?: boolean;
    /** Tiles around each player, or "client": what their own client saw. */
    range: number | "client";
    /** false: recorded without sound. */
    sound?: boolean;
    tickMs: number;
    ticks: number;
    /** The server's own number of the first tick. */
    worldTick: number;
    recordedAt: string;
    /** Size of the file, in the list only. */
    bytes?: number;
    /** When each player was recorded, as ticks: from, until, from, until, ... Not in the list, nor in the first format. */
    present?: number[][];
    /** Not in the list. */
    events?: ReplayEvent[];
};

/** A recording under way, from a tick on: its blocks as in a file, up to `info.ticks`. Its first answer has the content too. */
export type LiveReplay = { info: ReplayInfo; content?: string; blocks: string[] };

/** One tick of a player's stream: the bytes the server sent for it. `start` is the start of a stream, as at a login. */
export type ReplayTick = { at: number; start: boolean; data: ArrayBuffer };

export const REPLAY_FORMAT = 2;
/** The place of an area's own stream; a player's is that in `info.players`. */
export const OVERVIEW = 0xffff;
const POSITIONS = 0xfffe;
export type ReplayPosition = { place: number; x: number; y: number; level: number };
const NOT_A_REPLAY = "This is not a replay file.";
const CUT_OFF = "This replay file is damaged or cut off.";

type Bytes = Uint8Array<ArrayBuffer>;
/** A packed part of the recording: a block of everyone, or in the first format a chunk of one stream, `place`. */
type Part = { data: Bytes; place?: number };

async function gunzip(data: Bytes): Promise<Bytes> {
    try {
        return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    } catch {
        throw new Error(CUT_OFF);
    }
}

function unzstd(data: Bytes): Bytes {
    try {
        return decompress(data) as Bytes;
    } catch {
        throw new Error(CUT_OFF);
    }
}

const firstTick = (block: Bytes) => new DataView(block.buffer, block.byteOffset).getUint32(2);

/** The entries of an unpacked part: a stream's place (blocks only), tick, start flag, length and bytes each. */
function eachTick(data: Bytes, place: number | undefined, take: (place: number, tick: ReplayTick) => void): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const placeBytes = place === undefined ? 2 : 0;
    for (let at = 0; at < data.byteLength;) {
        const head = at + placeBytes;
        const end = head + 9 <= data.byteLength ? head + 9 + view.getUint32(head + 5) : Infinity;
        if (end > data.byteLength) throw new Error(CUT_OFF);
        take(place ?? view.getUint16(at), {
            at: view.getUint32(head), start: view.getUint8(head + 4) === 1,
            // A copy: a player's ticks do not keep everyone's in memory.
            get data() { return data.buffer.slice(data.byteOffset + head + 9, data.byteOffset + end); },
        });
        at = end;
    }
}

/**
 * A recording: a .tsreplay file, as server/plugins/agent/mcp/Replays.AgentMcp.js writes it, or one still under way. A player's stream
 * is unpacked when it is watched.
 */
export class Replay {
    private readonly streams = new Map<number, Promise<ReplayTick[]>>();
    /** Of `streams`, those that are unpacked: they grow with a recording under way. */
    private readonly unpacked = new Map<number, ReplayTick[]>();
    /** It is one of the game server's: its events can be changed. */
    onServer = false;

    private constructor(
        public info: ReplayInfo,
        /** What a client is sent before any stream: the greeting and the world's custom content. */
        readonly content: ArrayBuffer,
        private parts: Part[],
        /** Still being recorded: `append` adds to it. */
        public live: boolean,
    ) {
        info.events?.sort(byTime);
    }

    static async read(file: ArrayBuffer): Promise<Replay> {
        const { info, content, parts } = Replay.open(file);
        return new Replay(info, (await gunzip(content)).buffer, parts, false);
    }

    static async readLive({ info, content, blocks }: LiveReplay): Promise<Replay> {
        return new Replay(info, (await gunzip(new Uint8Array(fromBase64(content ?? "")))).buffer, blocks.map(partOf), true);
    }

    private static open(file: ArrayBuffer): { info: ReplayInfo; content: Bytes; parts: Part[] } {
        const headerEnd = file.byteLength >= 4 ? 4 + new DataView(file).getUint32(0) : Infinity;
        let header: ReplayInfo & { content: number; blocks: number[]; streams: number[][] };
        try {
            header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, headerEnd - 4)));
        } catch {
            throw new Error(NOT_A_REPLAY);
        }
        if (header?.format !== 1 && header?.format !== REPLAY_FORMAT) {
            throw new Error(header?.format ? "This replay was made with another version of the game." : NOT_A_REPLAY);
        }
        const { content, blocks, streams, ...info } = header;
        let at = headerEnd;
        const take = (length: number) => {
            if (at + length > file.byteLength) throw new Error(CUT_OFF);
            at += length;
            return new Uint8Array(file, at - length, length);
        };
        const packedContent = take(content);
        const parts = info.format === 1
            ? streams.flatMap((lengths, index) => lengths.map((length) => ({ data: take(length), place: index < info.players.length ? index : OVERVIEW })))
            : blocks.map((length) => ({ data: take(length) }));
        return { info, content: packedContent, parts };
    }

    /** What was recorded since: `more.info.ticks` is how far it goes now. */
    append({ info, blocks }: LiveReplay): void {
        const from = this.info.ticks;
        for (const block of blocks) {
            const part = partOf(block);
            this.parts.push(part);
            // A block can begin before what was asked for.
            this.addTo(this.unpacked, unzstd(part.data), from);
        }
        info.events?.sort(byTime);
        this.info = info;
    }

    /** The recording was saved: the rest comes from its file. */
    finish(file: ArrayBuffer): void {
        const { info, parts } = Replay.open(file);
        const fresh: Bytes[] = [];
        for (let i = parts.length - 1; i >= 0; i--) {
            const data = unzstd(parts[i].data);
            fresh.unshift(data);
            if (firstTick(data) <= this.info.ticks) break;
        }
        for (const data of fresh) this.addTo(this.unpacked, data, this.info.ticks);
        this.parts = parts;
        info.events?.sort(byTime);
        this.info = info;
        this.live = false;
    }

    private addTo(streams: Map<number, ReplayTick[]>, data: Bytes, from: number): void {
        eachTick(data, undefined, (place, tick) => {
            if (tick.at >= from) streams.get(place)?.push({ at: tick.at, start: tick.start, data: tick.data });
        });
    }

    /** The place of the area's own stream, which every recording of an area has. */
    get overview(): number | undefined {
        return this.info.overview ? OVERVIEW : undefined;
    }

    /** The ticks of the player at this place in `info.players`, or of the area (`overview`). */
    stream(index: number): Promise<ReplayTick[]> {
        let stream = this.streams.get(index);
        if (!stream) this.streams.set(index, (stream = this.unpack(index)));
        return stream;
    }

    /** Where the recorded players stood at this tick; empty for a recording made without positions. */
    async positions(tick: number): Promise<ReplayPosition[]> {
        if (!this.info.positions) return [];
        const entries = await this.stream(POSITIONS);
        let low = 0;
        for (let high = entries.length; low < high;) {
            const middle = (low + high) >> 1;
            if (entries[middle].at < tick) low = middle + 1;
            else high = middle;
        }
        const found: ReplayPosition[] = [];
        for (let i = low; i < entries.length && entries[i].at === tick; i++) {
            const view = new DataView(entries[i].data);
            found.push({ place: view.getUint16(0), x: view.getUint16(2), y: view.getUint16(4), level: view.getUint8(6) });
        }
        return found;
    }

    /** Whether this player was recorded at this tick. */
    async present(index: number, tick: number): Promise<boolean> {
        const ranges = this.info.present?.[index];
        if (!ranges) return (await this.stream(index)).some(({ at }) => at === tick);
        for (let i = 0; i < ranges.length; i += 2) if (tick >= ranges[i] && tick < ranges[i + 1]) return true;
        return false;
    }

    private async unpack(index: number): Promise<ReplayTick[]> {
        const ticks: ReplayTick[] = [];
        // Meanwhile `append` can add parts and `finish` replace them, and a block can hold ticks of the one before it.
        let { parts } = this;
        for (let i = 0; i < this.parts.length; i++) {
            if (parts !== this.parts) [parts, i] = [this.parts, 0];
            const { data, place } = parts[i];
            if (place !== undefined && place !== index) continue;
            const unpacked = place === undefined ? unzstd(data) : await gunzip(data);
            const from = ticks.length ? ticks[ticks.length - 1].at + 1 : 0;
            eachTick(unpacked, place, (of, tick) => {
                if (of === index && tick.at >= from) ticks.push({ at: tick.at, start: tick.start, data: tick.data });
            });
            // The page stays responsive between the blocks.
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (!ticks[0]?.start) throw new Error(CUT_OFF);
        this.unpacked.set(index, ticks);
        return ticks;
    }
}

const byTime = (a: ReplayEvent, b: ReplayEvent) => a.at - b.at || a.id - b.id;

const partOf = (block: string): Part => ({ data: new Uint8Array(fromBase64(block)) });

export function fromBase64(text: string): ArrayBuffer {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}
