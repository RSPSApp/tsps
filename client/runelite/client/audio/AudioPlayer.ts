import { addAudioContextResumeListeners, getAudioContextConstructor, isAudioSuspended, resumeAudioContextIfNeeded } from "../../../game/audio/audioContext";

/** RuneLite's AudioPlayer (`inject(AudioPlayer)`): plays a plugin's own sounds, also while the page is in the background. */
export class AudioPlayer {
    private context?: AudioContext;

    /**
     * Plays an address, such as an imported sound file, or the bytes of one, in any format the
     * browser knows. The gain is in decibels: 0 is as recorded, -20 a tenth of that.
     */
    async play(sound: string | Blob | ArrayBuffer, gain = 0): Promise<void> {
        const context = this.open();
        if (!context || isAudioSuspended()) return;
        const source = context.createBufferSource(), volume = context.createGain();
        source.buffer = await context.decodeAudioData(await bytes(sound));
        // A new context takes a moment to start. Before the first click or key it doesn't, and a late sound would be wrong.
        if (context.state !== "running") await started(context);
        if (context.state !== "running") return;
        volume.gain.value = 10 ** (gain / 20);
        source.connect(volume).connect(context.destination);
        source.start();
    }

    private open(): AudioContext | undefined {
        const AudioContextClass = getAudioContextConstructor();
        if (!this.context && AudioContextClass) {
            this.context = new AudioContextClass();
            addAudioContextResumeListeners(this.context);
        }
        if (this.context) resumeAudioContextIfNeeded(this.context);
        return this.context;
    }
}

const started = (context: AudioContext) => new Promise<unknown>((done) => {
    context.addEventListener("statechange", done, { once: true });
    setTimeout(done, 250);
});

async function bytes(sound: string | Blob | ArrayBuffer): Promise<ArrayBuffer> {
    // Decoding takes the buffer away from whoever gave it.
    if (sound instanceof ArrayBuffer) return sound.slice(0);
    if (typeof sound !== "string") return sound.arrayBuffer();
    const response = await fetch(sound);
    if (!response.ok) throw new Error(`The sound ${sound} did not load (${response.status})`);
    return response.arrayBuffer();
}
