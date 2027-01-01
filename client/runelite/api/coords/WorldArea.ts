/*
 * Copyright (c) 2018, Woox <https://github.com/wooxsolo>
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
import { WorldPoint } from "./WorldPoint";

/** How far apart two stretches of tiles are: 0 when they share one. */
const gap = (a: number, sizeA: number, b: number, sizeB: number): number => Math.max(0, b - (a + sizeA - 1), a - (b + sizeB - 1));

/** A rectangle of tiles on one plane, from its south-west tile (RuneLite's net.runelite.api.coords.WorldArea). */
export class WorldArea {
    private readonly x: number;
    private readonly y: number;
    private readonly width: number;
    private readonly height: number;
    private readonly plane: number;

    constructor(location: WorldPoint, width: number, height: number);
    constructor(x: number, y: number, width: number, height: number, plane: number);
    constructor(at: WorldPoint | number, ...rest: number[]) {
        [this.x, this.y, this.width, this.height, this.plane] = typeof at === "number" ? [at, ...rest] : [at.x, at.y, rest[0], rest[1], at.plane];
    }

    getX(): number {
        return this.x;
    }

    getY(): number {
        return this.y;
    }

    getWidth(): number {
        return this.width;
    }

    getHeight(): number {
        return this.height;
    }

    getPlane(): number {
        return this.plane;
    }

    private gaps(other: WorldArea | WorldPoint): [x: number, y: number] {
        const { x, y, width, height } = other instanceof WorldArea ? other : other.toWorldArea();
        return [gap(this.x, this.width, x, width), gap(this.y, this.height, y, height)];
    }

    /** In tiles, diagonal steps too, or MAX_SAFE_INTEGER across planes. 1 is the tile beside it. */
    distanceTo(other: WorldArea | WorldPoint): number {
        return other.getPlane() === this.plane ? this.distanceTo2D(other) : Number.MAX_SAFE_INTEGER;
    }

    distanceTo2D(other: WorldArea | WorldPoint): number {
        return Math.max(...this.gaps(other));
    }

    contains(point: WorldPoint): boolean {
        return this.distanceTo(point) === 0;
    }

    contains2D(point: WorldPoint): boolean {
        return this.distanceTo2D(point) === 0;
    }

    /** Right beside it, not diagonally. */
    isInMeleeDistance(other: WorldArea | WorldPoint | null): boolean {
        if (other?.getPlane() !== this.plane) return false;
        const [x, y] = this.gaps(other);
        return x + y === 1;
    }

    intersectsWith(other: WorldArea): boolean {
        return this.distanceTo(other) === 0;
    }

    /** Its south-west tile. */
    toWorldPoint(): WorldPoint {
        return new WorldPoint(this.x, this.y, this.plane);
    }

    toWorldPointList(): WorldPoint[] {
        return Array.from({ length: this.width * this.height }, (_, i) =>
            new WorldPoint(this.x + Math.floor(i / this.height), this.y + (i % this.height), this.plane));
    }
}
