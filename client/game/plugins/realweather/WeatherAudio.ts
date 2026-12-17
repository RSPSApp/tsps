import type { SoundEffectSystem } from "../../audio/SoundEffectSystem";
import type { AtmosphereFrame } from "./WeatherAtmosphere";

function noiseBuffer(context: AudioContext): AudioBuffer {
    const buffer = context.createBuffer(1, context.sampleRate * 7, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    return buffer;
}

function rainBuffer(context: AudioContext): AudioBuffer {
    const seconds = 13;
    const rate = context.sampleRate;
    const length = rate * seconds;
    const buffer = context.createBuffer(2, length, rate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    const pole = 1 - Math.exp(-2 * Math.PI * 1150 / rate);
    for (const channel of [left, right]) {
        let low = 0;
        for (let i = 0; i < length; i++) {
            const white = Math.random() * 2 - 1;
            low += (white - low) * pole;
            channel[i] = low * 0.39 + (white - low) * 0.12;
        }
    }

    // Mix short, individually panned drops into the continuous rain wash.
    for (let drop = 0; drop < seconds * 82; drop++) {
        const start = Math.floor(Math.random() * length);
        const size = Math.random();
        const duration = Math.floor(rate * (0.007 + size * 0.028));
        const cutoff = 1 - Math.exp(-2 * Math.PI * (4200 - size * 2900) / rate);
        const level = (0.28 + size * 0.40) * (0.45 + Math.random() * 0.55);
        const pan = Math.random();
        const leftLevel = level * Math.sqrt(1 - pan);
        const rightLevel = level * Math.sqrt(pan);
        let water = 0;
        for (let i = 0; i < duration; i++) {
            water += (Math.random() * 2 - 1 - water) * cutoff;
            const envelope = Math.min(1, i / (rate * 0.0015)) * (1 - i / duration) ** 3;
            const impact = water * envelope;
            const sample = (start + i) % length;
            left[sample] += impact * leftLevel;
            right[sample] += impact * rightLevel;
        }
    }
    return buffer;
}

function hailBuffer(context: AudioContext): AudioBuffer {
    const rate = context.sampleRate;
    const seconds = 8;
    const length = rate * seconds;
    const buffer = context.createBuffer(2, length, rate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let pellet = 0; pellet < seconds * 54; pellet++) {
        const start = Math.floor(Math.random() * length);
        const size = Math.random();
        const duration = Math.floor(rate * (0.004 + size * 0.018));
        const frequency = 2 * Math.PI * (2700 - size * 1600) / rate;
        const level = 0.24 + size * 0.46;
        const pan = Math.random();
        const leftLevel = level * Math.sqrt(1 - pan);
        const rightLevel = level * Math.sqrt(pan);
        for (let i = 0; i < duration; i++) {
            const envelope = (1 - i / duration) ** 3;
            const click = (Math.random() * 2 - 1) * 0.64 + Math.sin(i * frequency) * 0.36;
            const sample = (start + i) % length;
            left[sample] += click * envelope * leftLevel;
            right[sample] += click * envelope * rightLevel;
        }
    }
    return buffer;
}

type WeatherSource = { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };

function disconnect({ source, filter, gain }: WeatherSource): void {
    source.disconnect();
    filter.disconnect();
    gain.disconnect();
}

export class WeatherAudio {
    private system?: SoundEffectSystem;
    private output?: GainNode;
    private noise?: AudioBuffer;
    private rain?: WeatherSource;
    private hail?: WeatherSource;
    private wind?: WeatherSource;
    private snowWind?: WeatherSource;
    private thunder?: WeatherSource;
    private strike?: number;
    private nextUpdate = -Infinity;

    update(system: SoundEffectSystem | undefined, frame: AtmosphereFrame, now: number): void {
        if (!system || !frame.surface) {
            this.stop();
            return;
        }
        if (system !== this.system) {
            this.stop();
            this.system = system;
        }
        const strike = frame.lightningAge >= 0 && frame.lightningAge < 0.5 && this.strike !== frame.lightningSeed;
        if (now < this.nextUpdate && (!strike || this.output?.context.state !== "running")) return;
        this.nextUpdate = now + 90;
        if (!this.output) {
            try {
                this.output = system.ambientOutput();
            } catch {
                // An unavailable audio device should not interrupt rendering the weather.
                this.nextUpdate = now + 1000;
                return;
            }
        }
        const output = this.output;
        if (!output || output.context.state !== "running") return;

        const context = output.context as AudioContext;
        const time = context.currentTime;
        const shelter = frame.outdoor ? 1 : 0.24;
        const windSpeed = Math.max(0, frame.windSpeed - 1.5);
        const hail = frame.hail ?? 0;
        const severeSnow = frame.snow * (frame.kind === "Blizzard" ? 1 : frame.kind === "Thundersnow" ? 0.8 : 0);
        const heavySnow = frame.kind === "Heavy snow" ? frame.snow : 0;
        this.noise ??= noiseBuffer(context);
        this.wind ??= this.loop(output, this.noise, "lowpass", 220, 0);
        if (severeSnow + heavySnow > 0.025) this.snowWind ??= this.loop(output, this.noise, "bandpass", 390, 1.7);
        if (frame.rain > 0.01) this.rain ??= this.loop(output, rainBuffer(context), "lowpass", 6400, 0);
        if (hail > 0.01) this.hail ??= this.loop(output, hailBuffer(context), "lowpass", 5800, 0);
        const windLevel = Math.min(0.30, windSpeed * (0.008 + frame.gust * 0.006)) * (1 - frame.rain * 0.36);
        const snowLevel = severeSnow * (0.23 + frame.gust * 0.13) + heavySnow * 0.080;
        this.wind.filter.frequency.setTargetAtTime(frame.outdoor ?
            145 + windSpeed * 24 + frame.dust * 240 + severeSnow * 170 : 135, time, 0.24);
        this.wind.gain.gain.setTargetAtTime(shelter * Math.min(0.59, windLevel + snowLevel), time, 0.25);
        this.snowWind?.filter.frequency.setTargetAtTime(frame.outdoor ? 265 + severeSnow * 120 + frame.gust * 110 : 180, time, 0.35);
        this.snowWind?.gain.gain.setTargetAtTime(shelter * (severeSnow * 0.15 + heavySnow * 0.04) * (0.35 + frame.gust * 0.65), time, 0.38);
        this.rain?.filter.frequency.setTargetAtTime(frame.outdoor ? 6400 : 780, time, 0.2);
        this.rain?.gain.gain.setTargetAtTime(shelter * frame.rain * (0.34 - hail * 0.14), time, 0.26);
        this.hail?.filter.frequency.setTargetAtTime(frame.outdoor ? 5800 : 920, time, 0.2);
        this.hail?.gain.gain.setTargetAtTime(shelter * hail * 0.28, time, 0.26);
        if (strike) {
            this.strike = frame.lightningSeed;
            this.playThunder(output, this.noise, frame.lightningSeed, shelter);
        }
    }

    private loop(output: GainNode, buffer: AudioBuffer, type: BiquadFilterType, frequency: number, offset: number): WeatherSource {
        const context = output.context;
        const source = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        source.buffer = buffer;
        source.loop = true;
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = type === "bandpass" ? 0.52 : 0.65;
        gain.gain.value = 0;
        source.connect(filter).connect(gain).connect(output);
        source.start(0, offset);
        return { source, filter, gain };
    }

    private playThunder(output: GainNode, buffer: AudioBuffer, seed: number, shelter: number): void {
        this.stopThunder();
        const context = output.context;
        const source = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        const start = context.currentTime + 0.65 + (seed % 100) / 62;
        const level = Math.max(0.06, shelter) * 0.8;
        source.buffer = buffer;
        source.playbackRate.value = 0.86 + (seed % 47) / 190;
        filter.type = "lowpass";
        filter.Q.value = 0.68;
        filter.frequency.setValueAtTime(shelter === 1 ? 760 : 330, start);
        filter.frequency.exponentialRampToValueAtTime(88, start + 2);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(level, start + 0.075);
        gain.gain.exponentialRampToValueAtTime(level * 0.24, start + 0.38);
        gain.gain.linearRampToValueAtTime(level * 0.65, start + 0.58);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 3.75);
        source.connect(filter).connect(gain).connect(output);
        const thunder = this.thunder = { source, filter, gain };
        source.onended = () => {
            if (this.thunder === thunder) this.thunder = undefined;
            disconnect(thunder);
        };
        source.start(start, (seed % 11) * 0.12);
        source.stop(start + 3.8);
    }

    private stopThunder(): void {
        const thunder = this.thunder;
        if (!thunder) return;
        this.thunder = undefined;
        thunder.source.onended = null;
        thunder.source.stop();
        disconnect(thunder);
    }

    stop(): void {
        for (const loop of [this.wind, this.snowWind, this.rain, this.hail]) {
            if (!loop) continue;
            loop.source.stop();
            disconnect(loop);
        }
        this.stopThunder();
        this.wind = this.snowWind = this.rain = this.hail = undefined;
        this.system = undefined;
        this.output = undefined;
        this.noise = undefined;
        this.strike = undefined;
        this.nextUpdate = -Infinity;
    }
}
