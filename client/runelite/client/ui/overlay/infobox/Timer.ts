/*
 * Copyright (c) 2017, Adam <Adam@sigterm.info>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import { Color } from "@runelite/awt/Color";
import type { Plugin } from "../../../plugins/Plugin";
import type { BufferedImage } from "../../../util/AsyncBufferedImage";
import { InfoBox } from "./InfoBox";

/** java.time's ChronoUnit, as far as a timer needs it: a unit's length in milliseconds. */
export const ChronoUnit = { MILLIS: 1, SECONDS: 1000, MINUTES: 60_000, HOURS: 3_600_000 } as const;
export type ChronoUnit = (typeof ChronoUnit)[keyof typeof ChronoUnit];

/** RuneLite's Timer: an info box that counts down and then goes away. Times and durations are in milliseconds. */
export class Timer extends InfoBox {
    private readonly startTime = Date.now();
    private endTime: number;
    private duration: number;

    constructor(period: number, unit: ChronoUnit, image: BufferedImage | null, plugin: Plugin) {
        super(image, plugin);
        if (!(period > 0)) throw new RangeError("a timer needs a period above 0");
        this.duration = period * unit;
        this.endTime = this.startTime + this.duration;
    }

    getStartTime(): number {
        return this.startTime;
    }

    getEndTime(): number {
        return this.endTime;
    }

    getDuration(): number {
        return this.duration;
    }

    private timeLeft(): number {
        return this.endTime - Date.now();
    }

    getText(): string | null {
        const seconds = Math.trunc(this.timeLeft() / 1000);
        return `${Math.trunc((seconds % 3600) / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    }

    /** Red for the last tenth. */
    getTextColor(): Color | null {
        return Math.floor(this.timeLeft() / 1000) < Math.floor(this.duration / 1000) * 0.1 ? Color.RED.brighter() : Color.WHITE;
    }

    override render(): boolean {
        return this.timeLeft() >= 0;
    }

    override cull(): boolean {
        return this.timeLeft() <= 0;
    }

    /** A new duration, from when the timer started. */
    setDuration(duration: number): void {
        if (duration < 0) throw new RangeError("negative duration");
        this.duration = duration;
        this.endTime = this.startTime + duration;
    }

    /** A new duration, from now. */
    updateDuration(duration: number): void {
        if (duration < 0) throw new RangeError("negative duration");
        this.endTime = Date.now() + duration;
        this.duration = this.endTime - this.startTime;
    }
}
