/** What the list shows of a replay; the file's header holds this and where its parts are. */
export type ReplayInfo = {
    format: number;
    name: string;
    /** The recorded players, in the order of the file's streams. */
    players: string[];
    /** Everyone in the world was recorded. */
    world: boolean;
    /** This part of the world was recorded, and whoever was in it. */
    area?: { fromX: number; fromY: number; toX: number; toY: number; level?: number };
    /** The file has one more stream after the players': the area itself, with nobody watching. */
    overview?: boolean;
    /** Tiles around each player, or "client": what their own client saw. */
    range: number | "client";
    tickMs: number;
    ticks: number;
    /** The server's own number of the first tick. */
    worldTick: number;
    recordedAt: string;
    /** Size of the file, in the list only. */
    bytes?: number;
};

/** One tick of a player's stream: the bytes the server sent for it. `start` is the start of a stream, as at a login. */
export type ReplayTick = { at: number; start: boolean; data: ArrayBuffer };

export const REPLAY_FORMAT = 1;
const NOT_A_REPLAY = "This is not a replay file.";
const CUT_OFF = "This replay file is damaged or cut off.";

async function unzip(data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
    try {
        return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    } catch {
        throw new Error(CUT_OFF);
    }
}

/** A .tsreplay file, as server/plugins/agent/mcp/Replays.AgentMcp.js writes it. A player's stream is unpacked when it is watched. */
export class Replay {
    private readonly streams = new Map<number, Promise<ReplayTick[]>>();

    private constructor(
        readonly info: ReplayInfo,
        /** What a client is sent before any stream: the greeting and the world's custom content. */
        readonly content: ArrayBuffer,
        private readonly chunks: Uint8Array<ArrayBuffer>[][],
    ) {}

    static async read(file: ArrayBuffer): Promise<Replay> {
        const headerEnd = file.byteLength >= 4 ? 4 + new DataView(file).getUint32(0) : Infinity;
        let header: ReplayInfo & { content: number; streams: number[][] };
        try {
            header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, headerEnd - 4)));
        } catch {
            throw new Error(NOT_A_REPLAY);
        }
        if (header?.format !== REPLAY_FORMAT) throw new Error(header?.format ? "This replay was made with another version of the game." : NOT_A_REPLAY);
        const { content, streams, ...info } = header;
        let at = headerEnd;
        const take = (length: number) => {
            if (at + length > file.byteLength) throw new Error(CUT_OFF);
            at += length;
            return new Uint8Array(file, at - length, length);
        };
        const packedContent = take(content);
        const chunks = streams.map((lengths) => lengths.map(take));
        return new Replay(info, await unzip(packedContent), chunks);
    }

    /** The place of the area's own stream, which every recording of an area has. */
    get overview(): number | undefined {
        return this.info.overview ? this.info.players.length : undefined;
    }

    /** The ticks of the player at this place in `info.players`, or of the area (`overview`). */
    stream(index: number): Promise<ReplayTick[]> {
        let stream = this.streams.get(index);
        if (!stream) this.streams.set(index, (stream = this.unpack(index)));
        return stream;
    }

    private async unpack(index: number): Promise<ReplayTick[]> {
        const ticks: ReplayTick[] = [];
        for (const data of await Promise.all((this.chunks[index] ?? []).map(unzip))) {
            const view = new DataView(data);
            for (let at = 0; at < data.byteLength;) {
                const end = at + 9 <= data.byteLength ? at + 9 + view.getUint32(at + 5) : Infinity;
                if (end > data.byteLength) throw new Error(CUT_OFF);
                ticks.push({ at: view.getUint32(at), start: view.getUint8(at + 4) === 1, data: data.slice(at + 9, end) });
                at = end;
            }
        }
        if (!ticks[0]?.start) throw new Error(CUT_OFF);
        return ticks;
    }
}

export function fromBase64(text: string): ArrayBuffer {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}
