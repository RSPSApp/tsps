/** Bounded UTF-8 JSON framing inside the existing 16KiB plugin packet codec. */
import * as pako from "pako";
export const MAX_CHUNKED_PLUGIN_BYTES = 4 * 1024 * 1024;
export const MAX_COMPRESSED_PLUGIN_BYTES = 512 * 1024;
export const PLUGIN_CHUNK_PAYLOAD_CHARS = 12000;
export const MAX_PLUGIN_CHUNKS = 64;
const SINGLE_MESSAGE_BYTES = 14000;
const ASSEMBLY_TTL_MS = 10000;
const encoder = new TextEncoder();

function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function session(value: unknown): value is string {
    return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);
}

/** Base64 of raw bytes, built a block at a time: a byte-by-byte string append is quadratic on phones. */
export function encodeBase64(bytes: Uint8Array): string {
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += 0x2000) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x2000) as unknown as number[]));
    return btoa(parts.join(""));
}

export function decodeBase64(text: string): Uint8Array<ArrayBuffer> {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export function encodeChunkedPluginMessage(data: Record<string, unknown>): Record<string, unknown>[] {
    const pending = preparePluginMessage(data);
    return pending ? compressPluginMessage(pending) : [data];
}

export type PendingPluginMessage = { session: string; bytes: Uint8Array };

/** Small messages go directly through the existing codec. Freeze larger ones at the tick boundary. */
export function preparePluginMessage(data: Record<string, unknown>): PendingPluginMessage | undefined {
    if (!record(data) || !session(data.session)) throw new Error("Invalid plugin message session");
    const bytes = encoder.encode(JSON.stringify(data));
    if (bytes.length > MAX_CHUNKED_PLUGIN_BYTES) throw new Error("Plugin snapshot exceeds its byte limit");
    return bytes.length <= SINGLE_MESSAGE_BYTES ? undefined : { bytes, session: data.session };
}

export function compressPluginMessage({ bytes, session }: PendingPluginMessage): Record<string, unknown>[] {
    const compressed = pako.deflate(bytes);
    if (compressed.length > MAX_COMPRESSED_PLUGIN_BYTES) throw new Error("Compressed plugin snapshot exceeds its byte limit");
    const payload = encodeBase64(compressed);
    const total = Math.ceil(payload.length / PLUGIN_CHUNK_PAYLOAD_CHARS);
    if (total > MAX_PLUGIN_CHUNKS) throw new Error("Too many plugin message chunks");
    const id = crypto.randomUUID();
    return Array.from({ length: total }, (_, index) => ({
        type: "chunk", protocol: 1, session, id, index, total,
        encoding: "deflate-base64-json", payload: payload.slice(index * PLUGIN_CHUNK_PAYLOAD_CHARS, (index + 1) * PLUGIN_CHUNK_PAYLOAD_CHARS),
    }));
}

type Assembly = { session: string; id: string; encoding: string; total: number; started: number; parts: Map<number, string>; size: number };

export class ChunkedPluginMessageAssembler {
    private assembly?: Assembly;

    constructor(private readonly expectedSession?: string) {}

    clear(): void { this.assembly = undefined; }

    accept(frame: unknown, now: number = Date.now()): Record<string, unknown> | null {
        if (!record(frame) || !session(frame.session) ||
            (this.expectedSession !== undefined && frame.session !== this.expectedSession)) {
            throw new Error("Invalid plugin message session");
        }
        if (frame.type !== "chunk") {
            if (encoder.encode(JSON.stringify(frame)).length > SINGLE_MESSAGE_BYTES) throw new Error("Unframed plugin message too large");
            return frame;
        }
        const { id, index, total, payload } = frame;
        if (frame.protocol !== 1 || !["base64-json", "deflate-base64-json"].includes(frame.encoding as string) || !session(id) ||
            !Number.isInteger(index) || !Number.isInteger(total) || (index as number) < 0 ||
            (total as number) < 1 || (total as number) > MAX_PLUGIN_CHUNKS || (index as number) >= (total as number) ||
            typeof payload !== "string" || !payload.length || payload.length > PLUGIN_CHUNK_PAYLOAD_CHARS ||
            !/^[A-Za-z0-9+/]*={0,2}$/.test(payload) || ((index as number) < (total as number) - 1 && payload.includes("="))) {
            throw new Error("Invalid plugin chunk envelope");
        }
        if (this.assembly && now - this.assembly.started >= ASSEMBLY_TTL_MS) this.clear();
        if (!this.assembly) this.assembly = { session: frame.session, id, encoding:frame.encoding as string, total: total as number, started: now, parts: new Map(), size: 0 };
        const current = this.assembly;
        if (current.session !== frame.session || current.id !== id || current.total !== total || current.encoding!==frame.encoding) throw new Error("Another plugin message is incomplete");
        const previous = current.parts.get(index as number);
        if (previous !== undefined) {
            if (previous !== payload) { this.clear(); throw new Error("Conflicting plugin chunk"); }
            return null;
        }
        current.parts.set(index as number, payload);
        current.size += payload.length;
        if (current.size > Math.ceil(MAX_COMPRESSED_PLUGIN_BYTES / 3) * 4) { this.clear(); throw new Error("Plugin assembly exceeds byte limit"); }
        if (current.parts.size !== current.total) return null;
        this.clear();
        let joined = "";
        for (let i = 0; i < current.total; i++) joined += current.parts.get(i);
        let bytes = decodeBase64(joined);
        if (bytes.length > MAX_COMPRESSED_PLUGIN_BYTES) throw new Error("Plugin assembly exceeds byte limit");
        if (current.encoding === "deflate-base64-json") bytes = inflateBounded(bytes, MAX_CHUNKED_PLUGIN_BYTES);
        const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        if (!record(value) || value.session !== current.session || value.type === "chunk") throw new Error("Invalid assembled plugin message");
        return value;
    }
}

export function inflateBounded(bytes: Uint8Array, limit: number): Uint8Array<ArrayBuffer> {
    const inflater = new pako.Inflate({ chunkSize: 16384 });
    let length = 0;
    const parts: Uint8Array[] = [];
    inflater.onData = (part: Uint8Array) => {
        length += part.length;
        if (length > limit) throw new Error("Expanded plugin snapshot exceeds byte limit");
        parts.push(part);
    };
    inflater.push(bytes, true);
    if (inflater.err) throw new Error("Invalid compressed plugin snapshot");
    const result = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
        result.set(part, offset);
        offset += part.length;
    }
    return result;
}
