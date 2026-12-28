import { CacheIndex } from "../cache/CacheIndex";
import { CacheInfo } from "../cache/CacheInfo";
import { CacheSystem } from "../cache/CacheSystem";
import { detectCacheType } from "../cache/CacheType";
import { IndexType } from "../cache/IndexType";
import { isGroupMissingError } from "../cache/js5/GroupMissingError";
import { retryOnMissingGroup, type WaitForGroup } from "../cache/js5/retryOnMissingGroup";
import { ByteBuffer } from "../io/ByteBuffer";
import { RawSoundData, SoundEffect } from "./legacy/SoundEffect";
import { decodeWithOwnSetup } from "./vorbis/VorbisSample";

/** A sound effect's cache bytes: an older synth, or a sample that carries its own Vorbis setup. */
export type SoundEffectSource = { kind: "synth" | "sampled"; data: Uint8Array };

/** Decodes sound effects on another thread. */
export interface SoundEffectDecoder {
    readonly available: boolean;
    decodeEffect(source: SoundEffectSource, trimOnset: boolean): Promise<RawSoundData>;
}

function toUint8Array(data: Int8Array | Uint8Array): Uint8Array {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function playable(raw: RawSoundData): RawSoundData | undefined {
    return raw.samples.length > 0 ? raw : undefined;
}

/** Decodes a sound effect; `samples` is empty when it holds no sound. */
export function decodeSoundEffect(source: SoundEffectSource, trimOnset: boolean): RawSoundData {
    if (source.kind === "sampled") return decodeSampled(source.data);
    const { data } = source;
    const effect = SoundEffect.decode(new ByteBuffer(new Int8Array(data.buffer, data.byteOffset, data.byteLength)));
    const delayCycles = trimOnset ? effect.calculateDelay() : 0;
    const raw = effect.toRawSound();
    raw.delayCycles = delayCycles;
    return raw;
}

/** A sampled sound effect: [int setup length][Vorbis setup][Vorbis sample]. */
function decodeSampled(bytes: Uint8Array): RawSoundData {
    const setupLength = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    if (setupLength <= 0 || 4 + setupLength >= bytes.length) {
        return { sampleRate: 44100, samples: new Int8Array(0), start: 0, end: 0 };
    }
    const raw = decodeWithOwnSetup(bytes.subarray(4, 4 + setupLength), bytes.subarray(4 + setupLength));
    // Loop points only matter for a looping sample; a one-shot plays whole.
    return {
        sampleRate: raw.sampleRate,
        samples: raw.samples,
        start: raw.looped ? raw.start : 0,
        end: raw.looped ? raw.end : 0,
        delayCycles: 0,
    };
}

export class SoundEffectLoader {
    private readonly index?: CacheIndex;

    constructor(
        cacheInfo: CacheInfo,
        cacheSystem: CacheSystem,
        private readonly offThread?: SoundEffectDecoder,
        private readonly waitForGroup?: WaitForGroup,
    ) {
        const type = detectCacheType(cacheInfo);

        let indexId: number | undefined;
        if (type === "dat") {
            if (cacheSystem.indexExists(IndexType.DAT.sounds)) {
                indexId = IndexType.DAT.sounds;
            }
        } else if (type === "dat2") {
            const soundEffectsIdx = IndexType.DAT2.soundEffects;

            if (cacheSystem.indexExists(soundEffectsIdx)) {
                indexId = soundEffectsIdx;
            } else if (cacheSystem.indexExists(4)) {
                // Try index 4 directly
                indexId = 4;
            }
        }
        if (indexId !== undefined) {
            this.index = cacheSystem.getIndex(indexId);
        }
    }

    available(): boolean {
        return !!this.index;
    }

    /** Whether loadWithRetry decodes away from this thread, so a frame should not call load(). */
    get decodesOffThread(): boolean {
        return this.offThread?.available === true;
    }

    /** The sound's bytes, or undefined when it has none. Throws while its group is still missing. */
    private read(id: number): SoundEffectSource | undefined {
        if (!this.index) return undefined;
        // Newer sound effects (from 11988 in rev 241) are sampled: file 1 of their archive holds
        // their own Vorbis setup and a Vorbis sample, where the older synths are file 0.
        const fileIds = this.index.getFileIds?.(id);
        const sampled = !!fileIds && fileIds.length > 0 && fileIds[0] === 1;
        const file = sampled ? this.index.getFile(id, 1) : this.index.getFileSmart(id);
        if (!file) return undefined;
        return { kind: sampled ? "sampled" : "synth", data: toUint8Array(file.data) };
    }

    private tryDecode(id: number, trimOnset = true): RawSoundData | undefined {
        const source = this.read(id);
        return source && playable(decodeSoundEffect(source, trimOnset));
    }

    load(soundId: number, trimOnset = true): RawSoundData | undefined {
        if (!this.index) return undefined;
        try {
            return this.tryDecode(soundId, trimOnset);
        } catch (err) {
            // Missing groups are queued for on-demand fetch; the caller falls
            // back to loadWithRetry to pick the sound up once it lands.
            if (!isGroupMissingError(err)) {
                console.log("[SoundEffectLoader] failed to load sound", soundId, err);
            }
            return undefined;
        }
    }

    /**
     * Like load(), but waits out an on-demand fetch instead of skipping it, and decodes off this
     * thread where it can.
     */
    async loadWithRetry(soundId: number, trimOnset = true): Promise<RawSoundData | undefined> {
        if (!this.index) return undefined;
        try {
            const source = await retryOnMissingGroup(
                () => this.read(soundId),
                undefined,
                undefined,
                this.waitForGroup,
            );
            if (!source) return undefined;
            return playable(this.decodesOffThread
                ? await this.offThread!.decodeEffect(source, trimOnset)
                : decodeSoundEffect(source, trimOnset));
        } catch (err) {
            console.log("[SoundEffectLoader] failed to load sound", soundId, err);
            return undefined;
        }
    }
}
