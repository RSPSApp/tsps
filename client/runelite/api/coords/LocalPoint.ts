/*
 * Copyright (c) 2018 Abex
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
import { type WorldView, TOPLEVEL_WORLD_VIEW } from "../WorldView";
import type { WorldPoint } from "./WorldPoint";

const LOCAL_COORD_BITS = 7;
const HALF_TILE = 1 << (LOCAL_COORD_BITS - 1);
/** Tiles on a scene side. */
const SCENE_SIZE = 104;

/** Anything with a main world view: the RuneLite `Client`. */
type HasWorldView = { getTopLevelWorldView(): WorldView };

/**
 * RuneLite's LocalPoint: a point in a world view's scene, 128 units to a tile, from the scene's
 * south-west corner. The scene moves on a region load, so don't keep one across that.
 */
export class LocalPoint {
    constructor(
        readonly x: number,
        readonly y: number,
        readonly worldView: number = TOPLEVEL_WORLD_VIEW,
    ) {}

    /** The centre of a world tile, or null when it is outside the scene or, for a WorldPoint, on another plane. */
    static fromWorld(view: HasWorldView | WorldView, point: WorldPoint): LocalPoint | null;
    static fromWorld(view: HasWorldView | WorldView, x: number, y: number): LocalPoint | null;
    static fromWorld(view: HasWorldView | WorldView, pointOrX: WorldPoint | number, y = 0): LocalPoint | null {
        const wv = "getTopLevelWorldView" in view ? view.getTopLevelWorldView() : view;
        if (typeof pointOrX !== "number") {
            return pointOrX.plane === wv.getPlane() ? LocalPoint.fromWorld(wv, pointOrX.x, pointOrX.y) : null;
        }
        const sceneX = pointOrX - wv.getBaseX(), sceneY = y - wv.getBaseY();
        if (sceneX < 0 || sceneY < 0 || sceneX >= wv.getSizeX() || sceneY >= wv.getSizeY()) return null;
        return LocalPoint.fromScene(sceneX, sceneY, wv);
    }

    /** The centre of a scene tile. */
    static fromScene(sceneX: number, sceneY: number, view?: WorldView): LocalPoint {
        return new LocalPoint((sceneX << LOCAL_COORD_BITS) + HALF_TILE, (sceneY << LOCAL_COORD_BITS) + HALF_TILE, view?.getId());
    }

    getX(): number {
        return this.x;
    }

    getY(): number {
        return this.y;
    }

    getWorldView(): number {
        return this.worldView;
    }

    getSceneX(): number {
        return this.x >> LOCAL_COORD_BITS;
    }

    getSceneY(): number {
        return this.y >> LOCAL_COORD_BITS;
    }

    /** Straight-line distance in local units, or MAX_SAFE_INTEGER between world views. */
    distanceTo(other: LocalPoint): number {
        if (this.worldView !== other.worldView) return Number.MAX_SAFE_INTEGER;
        return Math.trunc(Math.hypot(this.x - other.x, this.y - other.y));
    }

    isInScene(): boolean {
        const size = SCENE_SIZE << LOCAL_COORD_BITS;
        return this.x >= 0 && this.x < size && this.y >= 0 && this.y < size;
    }

    dx(dx: number): LocalPoint {
        return this.plus(dx, 0);
    }

    dy(dy: number): LocalPoint {
        return this.plus(0, dy);
    }

    plus(dx: number, dy: number): LocalPoint {
        return new LocalPoint(this.x + dx, this.y + dy, this.worldView);
    }

    equals(other: LocalPoint | null | undefined): boolean {
        return !!other && other.x === this.x && other.y === this.y && other.worldView === this.worldView;
    }

    toString(): string {
        return `LocalPoint(x=${this.x}, y=${this.y}, worldView=${this.worldView})`;
    }
}
