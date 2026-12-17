import type { SoundEffectSource } from "../../rs/audio/SoundEffectLoader";
import type { RawSoundData as EffectSoundData } from "../../rs/audio/legacy/SoundEffect";
import type { RawSoundData as MusicSoundData } from "../../rs/audio/vorbis";
import { runAudioDecodeJob, type AudioDecodeJob, type AudioDecodeReply, type AudioDecodeRequest } from "./AudioDecodeJob";

type Pending = {
    job: AudioDecodeJob;
    resolve: (raw: any) => void;
    reject: (error: Error) => void;
};

function spawnWorker(): Worker {
    // Keep this exact `new Worker(new URL(...))` shape so webpack emits a worker chunk.
    return new Worker(new URL("./AudioDecodeWorker.ts", import.meta.url));
}

/**
 * Decodes music samples and sound effects on a Web Worker: one sample or synth can take longer
 * than a frame. Where the worker cannot run, `available` turns false and the queued sounds decode
 * on this thread, as callers then do themselves.
 */
export class AudioDecoder {
    private worker: Worker | undefined;
    private broken = false;
    private nextId = 1;
    private readonly pending = new Map<number, Pending>();
    /** The cache whose music setup the worker holds. */
    private musicCache: object | undefined;
    private musicSetup: Uint8Array | undefined;

    constructor(private readonly spawn: () => Worker = spawnWorker) {}

    get available(): boolean {
        return !this.broken && (this.worker !== undefined || typeof Worker !== "undefined");
    }

    decodeEffect(source: SoundEffectSource, trimOnset: boolean): Promise<EffectSoundData> {
        // The worker gets its own copy: the bytes may be a view of a whole cached archive.
        return this.run({ kind: "effect", source: { ...source, data: source.data.slice() }, trimOnset });
    }

    needsMusicSetup(cache: object): boolean {
        return this.musicCache !== cache;
    }

    /** `setup` is needed when `needsMusicSetup(cache)`. */
    decodeMusic(cache: object, data: Uint8Array, setup?: Uint8Array): Promise<MusicSoundData> {
        if (setup) {
            this.musicCache = cache;
            this.musicSetup = setup = setup.slice();
        }
        return this.run({ kind: "music", data: data.slice(), setup });
    }

    private run<T>(job: AudioDecodeJob): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const id = this.nextId++;
            this.pending.set(id, { job, resolve, reject });
            try {
                // Copied, not transferred: a worker that fails to start leaves the job to this thread.
                this.ensureWorker().postMessage({ id, job } satisfies AudioDecodeRequest);
            } catch {
                this.fallBack();
            }
        });
    }

    private ensureWorker(): Worker {
        if (this.worker) return this.worker;
        if (this.broken) throw new Error("The audio decoder worker is not available");
        const worker = this.spawn();
        worker.onmessage = ({ data }: MessageEvent<AudioDecodeReply>) => {
            const pending = this.pending.get(data.id);
            if (!pending) return;
            this.pending.delete(data.id);
            if (data.raw) pending.resolve(data.raw);
            else pending.reject(new Error(data.error ?? "The sound did not decode"));
        };
        worker.onerror = (event) => {
            event.preventDefault?.();
            this.fallBack();
        };
        this.worker = worker;
        return worker;
    }

    /** The worker did not start or died: decode what it still owes here, in order. */
    private fallBack(): void {
        this.broken = true;
        this.worker?.terminate();
        this.worker = undefined;
        const owed = [...this.pending.values()];
        this.pending.clear();
        // The setup went to the worker with an earlier sample; this thread has none yet.
        const firstMusic = owed.find(({ job }) => job.kind === "music")?.job;
        if (firstMusic?.kind === "music") firstMusic.setup ??= this.musicSetup;
        void (async () => {
            for (const { job, resolve, reject } of owed) await runAudioDecodeJob(job).then(resolve, reject);
        })();
    }
}

/** The page's one audio decoder: its worker starts with the first sound. */
export const audioDecoder = new AudioDecoder();
