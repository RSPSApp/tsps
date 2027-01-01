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
import { CollisionDataFlag as Flag } from "../CollisionDataFlag";
import type { WorldView } from "../WorldView";
import { LocalPoint } from "./LocalPoint";
import { WorldPoint } from "./WorldPoint";

/** How far apart two stretches of tiles are: 0 when they share one. */
const gap = (a: number, sizeA: number, b: number, sizeB: number): number => Math.max(0, b - (a + sizeA - 1), a - (b + sizeB - 1));

type Flags = (x: number, y: number) => number;

/** Outside the scene everything is closed. */
const flagsOf = (view: WorldView, plane: number): Flags => {
    const flags = view.getCollisionMaps()[plane]?.getFlags();
    return (x, y) => flags?.[x]?.[y] ?? 0xffffff;
};

/** Follows the straight line between two scene tiles, as the game does: in steps along its longer side. */
function isOpenLine(flags: Flags, from: LocalPoint, to: LocalPoint): boolean {
    const x1 = from.getSceneX(), y1 = from.getSceneY(), dx = to.getSceneX() - x1, dy = to.getSceneY() - y1;
    const wallX = Flag.BLOCK_LINE_OF_SIGHT_FULL | (dx < 0 ? Flag.BLOCK_LINE_OF_SIGHT_EAST : Flag.BLOCK_LINE_OF_SIGHT_WEST);
    const wallY = Flag.BLOCK_LINE_OF_SIGHT_FULL | (dy < 0 ? Flag.BLOCK_LINE_OF_SIGHT_NORTH : Flag.BLOCK_LINE_OF_SIGHT_SOUTH);
    const alongX = Math.abs(dx) > Math.abs(dy);
    const [start, steps, across, drift] = alongX ? [x1, dx, y1, dy] : [y1, dy, x1, dx];
    const [wallAlong, wallAcross] = alongX ? [wallX, wallY] : [wallY, wallX];
    const at = (along: number, side: number) => (alongX ? flags(along, side) : flags(side, along));
    const count = Math.abs(steps);
    // Sixteen bits behind the point, from the middle of the tile.
    const slope = Math.trunc((drift << 16) / count);
    let exact = (across << 16) + 0x8000 - (drift < 0 ? 1 : 0);
    for (let i = 1; i <= count; i++) {
        const along = start + i * Math.sign(steps), side = exact >>> 16;
        if (at(along, side) & wallAlong) return false;
        exact += slope;
        const next = exact >>> 16;
        if (next !== side && at(along, next) & wallAcross) return false;
    }
    return true;
}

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

    /**
     * Whether something this large can step one tile that way, past walls and objects. `extraCondition`
     * is asked about the tiles it steps onto, such as whether an NPC is in the way.
     */
    canTravelInDirection(view: WorldView, dx: number, dy: number, extraCondition: (point: WorldPoint) => boolean = () => true): boolean {
        dx = Math.sign(dx);
        dy = Math.sign(dy);
        if (!dx && !dy) return true;
        const from = LocalPoint.fromWorld(view, this.x, this.y);
        if (!from) return false;
        const flags = flagsOf(view, this.plane);
        const isBlocked = (x: number, y: number, walls: number) => (flags(x, y) & (Flag.BLOCK_MOVEMENT_FULL | walls)) !== 0;
        const isAllowed = (x: number, y: number) => extraCondition(WorldPoint.fromScene(view, x, y, this.plane));

        const startX = from.getSceneX() + dx, startY = from.getSceneY() + dy;
        const endX = startX + this.width - 1, endY = startY + this.height - 1;
        // The side that goes ahead.
        const aheadX = dx > 0 ? endX : startX, aheadY = dy > 0 ? endY : startY;
        const wallX = dx < 0 ? Flag.BLOCK_MOVEMENT_EAST : Flag.BLOCK_MOVEMENT_WEST;
        const wallY = dy < 0 ? Flag.BLOCK_MOVEMENT_NORTH : Flag.BLOCK_MOVEMENT_SOUTH;

        if (dx) {
            const south = Flag.BLOCK_MOVEMENT_SOUTH | (dx < 0 ? Flag.BLOCK_MOVEMENT_SOUTH_EAST : Flag.BLOCK_MOVEMENT_SOUTH_WEST);
            const north = Flag.BLOCK_MOVEMENT_NORTH | (dx < 0 ? Flag.BLOCK_MOVEMENT_NORTH_EAST : Flag.BLOCK_MOVEMENT_NORTH_WEST);
            for (let y = startY; y <= endY; y++) {
                if (isBlocked(aheadX, y, wallX) || !isAllowed(aheadX, y)) return false;
                // Nor a wall between the tiles it comes to stand on.
                if ((y > startY && isBlocked(aheadX, y, south)) || (y < endY && isBlocked(aheadX, y, north))) return false;
            }
        }
        if (dy) {
            const west = Flag.BLOCK_MOVEMENT_WEST | (dy < 0 ? Flag.BLOCK_MOVEMENT_NORTH_WEST : Flag.BLOCK_MOVEMENT_SOUTH_WEST);
            const east = Flag.BLOCK_MOVEMENT_EAST | (dy < 0 ? Flag.BLOCK_MOVEMENT_NORTH_EAST : Flag.BLOCK_MOVEMENT_SOUTH_EAST);
            for (let x = startX; x <= endX; x++) {
                if (isBlocked(x, aheadY, wallY) || !isAllowed(x, aheadY)) return false;
                if ((x > startX && isBlocked(x, aheadY, west)) || (x < endX && isBlocked(x, aheadY, east))) return false;
            }
        }
        if (dx && dy) {
            const corner = dx < 0
                ? (dy < 0 ? Flag.BLOCK_MOVEMENT_NORTH_EAST : Flag.BLOCK_MOVEMENT_SOUTH_EAST)
                : (dy < 0 ? Flag.BLOCK_MOVEMENT_NORTH_WEST : Flag.BLOCK_MOVEMENT_SOUTH_WEST);
            if (isBlocked(aheadX, aheadY, corner) || !isAllowed(aheadX, aheadY)) return false;
            // A single tile also has to get past the two beside its step.
            if (this.width === 1 && isBlocked(aheadX, aheadY - dy, wallX) && isAllowed(aheadX, startY)) return false;
            if (this.height === 1 && isBlocked(aheadX - dx, aheadY, wallY) && isAllowed(startX, aheadY)) return false;
        }
        return true;
    }

    /** The tiles of its edge that can be seen from another area. */
    private facing(other: WorldArea): WorldPoint[] {
        const right = this.x + this.width - 1, top = this.y + this.height - 1;
        const isEast = other.x + other.width - 1 > right, isWest = other.x < this.x;
        const isSouth = other.y < this.y, isNorth = other.y + other.height - 1 > top;
        return this.toWorldPointList().filter(({ x, y }) =>
            ((isEast || isWest) && x === (isEast ? right : this.x)) || ((isSouth || isNorth) && y === (isSouth ? this.y : top)));
    }

    /**
     * Whether something here can see, and so shoot at, an area. The other way round can differ.
     * Areas that overlap don't see each other.
     */
    hasLineOfSightTo(view: WorldView, other: WorldArea | WorldPoint): boolean {
        const area = other instanceof WorldArea ? other : other.toWorldArea();
        if (this.intersectsWith(area)) return false;
        // A world view has places on its own plane only.
        const flags = flagsOf(view, this.plane);
        const inScene = (points: WorldPoint[]) => points.map((point) => LocalPoint.fromWorld(view, point)).filter((point) => point !== null);
        const targets = inScene(area.facing(this));
        return inScene(this.facing(area)).some((from) => targets.some((to) => isOpenLine(flags, from, to)));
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
