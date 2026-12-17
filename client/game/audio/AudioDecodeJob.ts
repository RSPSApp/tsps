import { BuildSteps } from "../../common/utils/BuildSteps";
import { decodeSoundEffect, type SoundEffectSource } from "../../rs/audio/SoundEffectLoader";
import type { RawSoundData as EffectSoundData } from "../../rs/audio/legacy/SoundEffect";
import { type RawSoundData as MusicSoundData, VorbisSample, initVorbisSetup, resetSetup } from "../../rs/audio/vorbis";

/** The bytes of one sound, read from the cache on the main thread and decoded here. */
export type AudioDecodeJob =
    | { kind: "effect"; source: SoundEffectSource; trimOnset: boolean }
    /** `setup` (the music samples' shared codebooks) comes with the first sample of each cache. */
    | { kind: "music"; data: Uint8Array; setup?: Uint8Array };

export type AudioDecodeRequest = { id: number; job: AudioDecodeJob };
export type AudioDecodeReply = { id: number; raw?: EffectSoundData | MusicSoundData; error?: string };

export async function runAudioDecodeJob(job: AudioDecodeJob): Promise<EffectSoundData | MusicSoundData> {
    if (job.kind === "effect") return decodeSoundEffect(job.source, job.trimOnset);
    if (job.setup) {
        resetSetup();
        initVorbisSetup(job.setup);
    }
    // In slices, so a sound effect asked for during a long sample does not wait for all of it.
    return new BuildSteps().run(new VorbisSample(job.data).toRawSoundSteps());
}
