/*
 * @license BSD 2-Clause License
 *
 * Copyright (c) 2026, MouldyToast
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * * Redistributions of source code must retain the above copyright notice, this
 *   list of conditions and the following disclaimer.
 *
 * * Redistributions in binary form must reproduce the above copyright notice,
 *   this list of conditions and the following disclaimer in the documentation
 *   and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
/**
 * Draws the minimap's ground, walls and map-scene sprites into one north-up picture at the
 * selected zoom, the way the live client does. MinimapRenderer then rotates that picture once.
 *
 * Ported from MouldyToast's Python_RS (web/widgets/gl/MinimapTerrain.js and MinimapScenery.js).
 */
import type { MinimapFloor } from "../../game/scene/MinimapFloorStore";
import type { IndexedSprite } from "../../rs/sprite/IndexedSprite";

/** Colours are 0xAABBGGRR: the byte order of an RGBA texture on a little-endian machine. */
const GROUND_CLEAR = 0xff010000; // The client clears its picture to RGB 1.
const WALL_COLOR = 0xffeeeeee;
const INTERACTIVE_WALL_COLOR = 0xff0000ee;
/** Pixels drawn beyond the mask, shared by both sides. */
const PADDING = 16;

/** One loaded map square, or the whole of an instance, placed in the world. */
export interface MinimapRasterMap extends MinimapFloor {
    baseX: number;
    baseY: number;
    size: number;
}

export interface MinimapRasterView {
    /** World position at the middle of the minimap, in 1/128 tiles. */
    fineX: number;
    fineY: number;
    /** Pixels per tile. */
    zoom: number;
    maskWidth: number;
    maskHeight: number;
}

interface SceneSprite {
    colors: Uint32Array;
    /** The whole frame, then the part of it that has pixels. */
    width: number;
    height: number;
    trimX: number;
    trimY: number;
    trimWidth: number;
    trimHeight: number;
}

interface Placement {
    x: number;
    slot: number;
    wall?: { shape: number; direction: number; color: number };
    /** Offsets centre the sprite on its loc's footprint, in quarter tiles. */
    sprite?: { image: SceneSprite; offsetX: number; offsetY: number };
}

// Which of a tile's 8 x 8 cells show the overlay, bit 0 in the north-west. Shapes 0 and 1 are solid.
const SHAPE_CELLS = [
    0n, 0xffffffffffffffffn, 0x7f3f1f0f07030100n, 0x000101030307070fn,
    0x8080c0c0e0e0f0f0n, 0xfffefefcfcf8f8f0n, 0x7f7f3f3f1f1f0f0fn,
    0x0f0f0f0f0f0f0f0fn, 0x0703010000000000n, 0xf8fcfeffffffffffn,
    0x00010103070f3fffn, 0xfffefefcf8f0c000n, 0x7e3c000000000000n,
];
/** Per rotation: x mirror, x step, y mirror and y step, one hex digit each. */
const ROTATIONS = [0x0108, 0x7801, 0x7178, 0x0871];
const shapeMasks = new Map<number, Uint8Array>();

/** The overlay pixels of a shaped tile. Neighbouring tiles differ in size at fractional zoom. */
function shapeMask(packedShape: number, width: number, height: number): Uint8Array {
    const key = (packedShape * 64 + width) * 64 + height;
    const cached = shapeMasks.get(key);
    if (cached) return cached;
    const cells = SHAPE_CELLS[packedShape >> 2];
    const rotation = ROTATIONS[packedShape & 3];
    // The client truncates the reciprocal before it multiplies the pixel's centre.
    const stepX = Math.trunc(128 / width);
    const stepY = Math.trunc(128 / height);
    const mask = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const row = ((((8 * y + 4) * stepY) >> 7) ^ ((rotation >> 4) & 15)) * (rotation & 15);
        for (let x = 0; x < width; x++) {
            const column = ((((8 * x + 4) * stepX) >> 7) ^ (rotation >> 12)) * ((rotation >> 8) & 15);
            mask[y * width + x] = Number((cells >> BigInt(row + column)) & 1n);
        }
    }
    shapeMasks.set(key, mask);
    return mask;
}

/** Map-scene sprites with their palettes applied. */
function resolveSprites(sprites: readonly (IndexedSprite | undefined)[]): (SceneSprite | undefined)[] {
    return Array.from(sprites, (sprite) => {
        if (!sprite?.subWidth || !sprite.subHeight) return undefined;
        const colors = new Uint32Array(sprite.subWidth * sprite.subHeight);
        for (let i = 0; i < colors.length; i++) {
            const index = sprite.pixels[i];
            if (index === 0) continue;
            const rgb = sprite.palette[index];
            colors[i] = 0xff000000 | ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff);
        }
        return {
            colors,
            width: sprite.width,
            height: sprite.height,
            trimX: sprite.xOffset,
            trimY: sprite.yOffset,
            trimWidth: sprite.subWidth,
            trimHeight: sprite.subHeight,
        };
    });
}

const contains = (map: MinimapRasterMap, x: number, y: number): boolean =>
    x >= map.baseX && y >= map.baseY && x < map.baseX + map.size && y < map.baseY + map.size;

/**
 * Every wall and sprite by world row, in the client's drawing order. A square also carries the
 * sprites of the tiles around it; those only count while the square they stand in is not loaded,
 * or a felled tree would come back from its neighbour's copy.
 */
function indexPlacements(
    maps: readonly MinimapRasterMap[],
    sprites: readonly (SceneSprite | undefined)[],
): Map<number, Placement[]> {
    const rows = new Map<number, Placement[]>();
    const seen = new Set<string>();
    const add = (y: number, placement: Placement): void => {
        const row = rows.get(y);
        if (row) row.push(placement);
        else rows.set(y, [placement]);
    };
    for (const map of maps) {
        const { walls, sprites: records } = map;
        for (let i = 0; i < walls.length; i += 4) {
            const shape = walls[i + 2];
            const flags = walls[i + 3];
            add(map.baseY + walls[i + 1], {
                x: map.baseX + walls[i],
                slot: (flags & 8 ? 3 : 0) + (shape === 9 ? 1 : 0),
                wall: { shape, direction: flags & 3, color: flags & 4 ? INTERACTIVE_WALL_COLOR : WALL_COLOR },
            });
        }
        for (let i = 0; i < records.length; i += 6) {
            const image = sprites[records[i]];
            if (!image) continue;
            const x = map.baseX + records[i + 1];
            const y = map.baseY + records[i + 2];
            const slot = records[i + 5];
            if (!contains(map, x, y) && maps.some((other) => contains(other, x, y))) continue;
            const key = `${x},${y},${slot}`;
            if (seen.has(key)) continue;
            seen.add(key);
            add(y, {
                x,
                slot,
                sprite: {
                    image,
                    offsetX: Math.trunc((4 * records[i + 3] - image.trimWidth) / 2),
                    offsetY: Math.trunc((4 * records[i + 4] - image.trimHeight) / 2),
                },
            });
        }
    }
    for (const row of rows.values()) row.sort((a, b) => a.x - b.x || a.slot - b.slot);
    return rows;
}

/** A quarter-tile position in pixels, between its tile's two whole-pixel edges. */
function projectQuarter(quarter: number, start: number, step: number): number {
    const edge = start + (quarter >> 2) * step;
    const first = Math.trunc(edge);
    return first + (((Math.trunc(edge + step) - first) * (quarter & 3)) >> 2);
}

export class MinimapRaster {
    /** Width and height of the picture. */
    side = 0;
    pixels = new Uint32Array(0);
    bytes = new Uint8Array(0);

    /** The ground without walls and sprites, so a door or tree repaints over it. */
    private ground = new Uint32Array(0);
    private maps: MinimapRasterMap[] = [];
    private rows = new Map<number, Placement[]>();
    private spriteSource?: readonly (IndexedSprite | undefined)[];
    private sprites: (SceneSprite | undefined)[] = [];
    private zoom = 0;
    /** World tile at the south-west corner, and where its corner is in the picture. */
    private tileX = 0;
    private tileY = 0;
    private startX = 0;
    private startY = 0;

    /** Redraws what changed since the last call. Returns false if the picture is still right. */
    update(
        maps: readonly MinimapRasterMap[],
        mapScenes: readonly (IndexedSprite | undefined)[] | undefined,
        view: MinimapRasterView,
    ): boolean {
        const old = this.maps;
        const layoutChanged = maps.length !== old.length || maps.some((map, i) =>
            map.baseX !== old[i].baseX || map.baseY !== old[i].baseY || map.size !== old[i].size);
        const groundChanged = layoutChanged || maps.some((map, i) => map.terrain !== old[i].terrain);
        const placementsChanged = layoutChanged || mapScenes !== this.spriteSource ||
            maps.some((map, i) => map.walls !== old[i].walls || map.sprites !== old[i].sprites);
        if (groundChanged || placementsChanged) this.maps = maps.slice();
        if (placementsChanged) {
            if (mapScenes !== this.spriteSource) {
                this.spriteSource = mapScenes;
                this.sprites = resolveSprites(mapScenes ?? []);
            }
            this.rows = indexPlacements(maps, this.sprites);
        }

        const { zoom } = view;
        const side = Math.max(view.maskWidth, view.maskHeight) + PADDING;
        const halfSpan = Math.trunc(((side >> 1) * 128) / zoom);
        const westFine = Math.floor(view.fineX) - halfSpan;
        const southFine = Math.floor(view.fineY) - halfSpan;
        const tileX = westFine >> 7;
        const tileY = southFine >> 7;
        const startX = -Math.trunc(((westFine & 127) * zoom) / 128);
        const startY = side + Math.trunc(((southFine & 127) * zoom) / 128);
        const moved = side !== this.side || zoom !== this.zoom || tileX !== this.tileX || tileY !== this.tileY ||
            startX !== this.startX || startY !== this.startY;
        if (!groundChanged && !placementsChanged && !moved) return false;

        if (side !== this.side) {
            this.pixels = new Uint32Array(side * side);
            this.bytes = new Uint8Array(this.pixels.buffer);
            this.ground = new Uint32Array(side * side);
        }
        Object.assign(this, { side, zoom, tileX, tileY, startX, startY });
        if (groundChanged || moved) this.drawGround();
        this.pixels.set(this.ground);
        this.drawPlacements();
        return true;
    }

    private drawGround(): void {
        const { ground, side, tileX, tileY, startX, startY, zoom } = this;
        ground.fill(GROUND_CLEAR);
        for (const { terrain, baseX, baseY, size } of this.maps) {
            const firstX = Math.max(0, tileX - baseX);
            const firstY = Math.max(0, tileY - baseY);
            const mapX = startX + (baseX - tileX) * zoom;
            const mapY = startY - (baseY - tileY) * zoom;
            for (let y = firstY; y < size; y++) {
                const top = Math.trunc(mapY - (y + 1) * zoom);
                if (top < 0) break;
                const bottom = Math.trunc(mapY - y * zoom);
                let left = Math.trunc(mapX + firstX * zoom);
                for (let x = firstX; x < size; x++) {
                    const right = Math.trunc(mapX + (x + 1) * zoom);
                    if (right > side) break;
                    const index = (y * size + x) * 2;
                    this.drawTile(left, top, right, bottom, terrain[index], terrain[index + 1]);
                    left = right;
                }
            }
            // The upper surfaces of tiles that show more than one, in drawing order.
            for (let i = 2 * size * size; i < terrain.length; i += 3) {
                const x = terrain[i] % size;
                const y = Math.floor(terrain[i] / size);
                if (x < firstX || y < firstY) continue;
                const top = Math.trunc(mapY - (y + 1) * zoom);
                const right = Math.trunc(mapX + (x + 1) * zoom);
                if (top < 0 || right > side) continue;
                this.drawTile(Math.trunc(mapX + x * zoom), top, right, Math.trunc(mapY - y * zoom),
                    terrain[i + 1], terrain[i + 2]);
            }
        }
    }

    private drawTile(left: number, top: number, right: number, bottom: number, packed: number, overlay: number): void {
        if (packed === 0) return;
        const { ground, side } = this;
        const shape = packed >>> 24;
        const base = packed & 0xffffff;
        const firstX = Math.max(0, left);
        const lastY = Math.min(side, bottom);
        if (shape === 0) {
            for (let y = top; y < lastY; y++) ground.fill(base | 0xff000000, y * side + firstX, y * side + right);
            return;
        }
        const width = right - left;
        const mask = shapeMask(shape, width, bottom - top);
        for (let y = top; y < lastY; y++) {
            let sample = (y - top) * width + firstX - left;
            for (let x = firstX; x < right; x++) {
                if (mask[sample++]) ground[y * side + x] = overlay;
                else if (base) ground[y * side + x] = base | 0xff000000;
            }
        }
    }

    private drawPlacements(): void {
        const { side, zoom, startX, startY } = this;
        // As with the ground, a tile is drawn only while its far edges are inside the picture.
        for (let y = 0; Math.trunc(startY - (y + 1) * zoom) >= 0; y++) {
            const row = this.rows.get(this.tileY + y);
            if (!row) continue;
            for (const { x: worldX, wall, sprite } of row) {
                const x = worldX - this.tileX;
                if (x < 0) continue;
                if (Math.trunc(startX + (x + 1) * zoom) > side) break;
                if (sprite) this.drawSprite(sprite, x, y);
                else if (wall) this.drawWall(wall, x, y);
            }
        }
    }

    private drawSprite({ image, offsetX, offsetY }: NonNullable<Placement["sprite"]>, x: number, y: number): void {
        const { pixels, side, startX, startY, zoom } = this;
        const { trimWidth, trimHeight } = image;
        const left = projectQuarter(4 * x + offsetX, startX, zoom);
        const top = projectQuarter(4 * y + offsetY + trimHeight, startY, -zoom);
        // The trimmed part sets the scale and position; the whole frame is then drawn from there.
        const width = Math.trunc(
            ((projectQuarter(4 * x + offsetX + trimWidth, startX, zoom) - left) * image.width) / trimWidth);
        const height = Math.trunc(
            ((projectQuarter(4 * y + offsetY, startY, -zoom) - top) * image.height) / trimHeight);
        if (width <= 0 || height <= 0) return;
        const stepX = Math.trunc((65536 * image.width) / width);
        const stepY = Math.trunc((65536 * image.height) / height);
        const right = Math.min(side, left + width);
        const bottom = Math.min(side, top + height);
        for (let py = Math.max(0, top); py < bottom; py++) {
            const row = (((py - top) * stepY) >> 16) - image.trimY;
            if (row < 0 || row >= trimHeight) continue;
            for (let px = Math.max(0, left); px < right; px++) {
                const column = (((px - left) * stepX) >> 16) - image.trimX;
                if (column < 0 || column >= trimWidth) continue;
                const color = image.colors[row * trimWidth + column];
                if (color !== 0) pixels[py * side + px] = color;
            }
        }
    }

    private drawWall({ shape, direction, color }: NonNullable<Placement["wall"]>, x: number, y: number): void {
        const { side, startX, startY, zoom } = this;
        const left = Math.trunc(startX + x * zoom);
        const right = Math.trunc(startX + (x + 1) * zoom);
        const top = Math.trunc(startY - (y + 1) * zoom);
        const bottom = Math.trunc(startY - y * zoom);
        const fill = (x0: number, y0: number, x1: number, y1: number): void => {
            const from = Math.max(0, x0);
            for (let py = y0; py < y1 && py < side; py++) {
                if (from < x1) this.pixels.fill(color, py * side + from, py * side + x1);
            }
        };
        if (shape === 9) {
            const falling = (direction & 1) !== 0;
            this.drawDiagonal(left, falling ? top : bottom - 1, right - 1, falling ? bottom - 1 : top, color);
        } else if (shape === 3) {
            const width = Math.max(1, (right - left) >> 2);
            const height = Math.max(1, (bottom - top) >> 2);
            const x0 = direction === 0 || direction === 3 ? left : right - width;
            const y0 = direction < 2 ? top : bottom - height;
            fill(x0, y0, x0 + width, y0 + height);
        } else {
            // West, north, east, south. A corner wall (shape 2) adds the next edge clockwise.
            for (let i = 0; i < (shape === 2 ? 2 : 1); i++) {
                const edge = (direction + i) & 3;
                if (edge === 0) fill(left, top, left + 1, bottom);
                else if (edge === 1) fill(left, top, right, top + 1);
                else if (edge === 2) fill(right - 1, top, right, bottom);
                else fill(left, bottom - 1, right, bottom);
            }
        }
    }

    /** The client's line: whole steps along the longer axis, 16.16 fixed point along the other. */
    private drawDiagonal(x: number, y: number, endX: number, endY: number, color: number): void {
        const { pixels, side } = this;
        let dx = endX - x;
        let dy = endY - y;
        if (dx + dy < 0) {
            x = endX;
            y = endY;
            dx = -dx;
            dy = -dy;
        }
        if (dx > dy) {
            const step = Math.round((dy * 65536) / dx);
            let fixedY = y * 65536 + 32768;
            for (let i = 0; i <= dx; i++, x++, fixedY += step) {
                const row = fixedY >> 16;
                if (x >= 0 && row < side) pixels[row * side + x] = color;
            }
        } else {
            const step = Math.round((dx * 65536) / dy);
            let fixedX = x * 65536 + 32768;
            for (let i = 0; i <= dy && y < side; i++, y++, fixedX += step) {
                const column = fixedX >> 16;
                if (column >= 0) pixels[y * side + column] = color;
            }
        }
    }
}
