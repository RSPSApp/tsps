/*
 * Copyright (c) 2023, dennisdev
 * Copyright (c) 2022, Abex
 * Copyright (c) 2022, Mark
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
import { LocModelType } from "../config/loctype/LocModelType";
import { LocTypeLoader } from "../config/loctype/LocTypeLoader";
import { Scene } from "../scene/Scene";
import type { SceneTile } from "../scene/SceneTile";
import { type EntityTag, getIdFromTag, isEntityInteractive } from "../scene/entity/EntityTag";
import { IndexedSprite } from "../sprite/IndexedSprite";
import { SpritePixels } from "../sprite/SpritePixels";

/** What stands on a minimap floor. Coordinates are tiles from the map square's south-west corner. */
export interface MinimapPlacements {
    /**
     * Four bytes per wall: x, y, shape (LocModelType) and flags (bits 0-1 rotation, 4 interactive,
     * 8 on the plane above, shown through this one).
     */
    walls: Uint8Array;
    /**
     * Six values per map-scene sprite: sprite, x, y, the loc's width and height, and drawing order
     * within the tile (wall, loc, floor decoration, then the same on the plane above). Tiles around
     * the square are included, for sprites that reach into it.
     */
    sprites: Int16Array;
}

/** 0xRRGGBB to 0xBBGGRR, so the bytes are in RGBA order. */
const swapRedBlue = (rgb: number): number => ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff);

const tileShape2D = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1],
    [1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1],
    [0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0],
    [1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 1],
    [1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1],
];

const tileRotation2D = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    [12, 8, 4, 0, 13, 9, 5, 1, 14, 10, 6, 2, 15, 11, 7, 3],
    [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
    [3, 7, 11, 15, 2, 6, 10, 14, 1, 5, 9, 13, 0, 4, 8, 12],
];

export class MinimapImageRenderer {
    constructor(
        readonly locTypeLoader: LocTypeLoader,
        readonly mapScenes: IndexedSprite[],
    ) {}

    /**
     * The ground colours the minimap is drawn from, without the scene's border. Two values per
     * tile, x first from the south-west: (shape * 4 + rotation) << 24 | base colour, then the
     * overlay colour of a shaped tile. A tile that shows several surfaces keeps the others at the
     * end, in drawing order, as [tile index, base, overlay].
     */
    renderTerrain(scene: Scene, level: number, border: number): Uint32Array {
        const sizeX = scene.sizeX - border * 2;
        const sizeY = scene.sizeY - border * 2;
        const tiles = new Uint32Array(sizeX * sizeY * 2);
        const extra: number[] = [];
        const add = (tile: SceneTile | undefined, index: number): void => {
            const model = tile?.tileModel;
            if (!model) return;
            const solid = model.shape <= 1;
            const base = swapRedBlue(model.shape === 1 ? model.overlayRgb : model.underlayRgb);
            const packed = solid ? base : (((model.shape * 4 + model.rotation) << 24) | base) >>> 0;
            if (packed === 0) return;
            // The client keeps black apart from "no colour" on a shaped tile's overlay.
            const overlay = solid ? 0 : (swapRedBlue(Math.max(1, model.overlayRgb)) | 0xff000000) >>> 0;
            if (tiles[index * 2] !== 0) extra.push(index, packed, overlay);
            else {
                tiles[index * 2] = packed;
                tiles[index * 2 + 1] = overlay;
            }
        };
        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++) {
                const sceneX = x + border;
                const sceneY = y + border;
                const index = y * sizeX + x;
                if ((scene.tileRenderFlags[level][sceneX][sceneY] & 0x18) === 0) {
                    const tile = scene.tiles[level][sceneX][sceneY];
                    // A bridge deck without a colour of its own shows the ground under it.
                    const deck = tile?.tileModel;
                    if (tile?.linkedBelow && !(deck?.shape === 1 ? deck.overlayRgb : deck?.underlayRgb)) {
                        add(tile.linkedBelow, index);
                    }
                    add(tile, index);
                }
                if (level < 3 && (scene.tileRenderFlags[level + 1][sceneX][sceneY] & 0x8) !== 0) {
                    add(scene.tiles[level + 1][sceneX][sceneY], index);
                }
            }
        }
        if (extra.length === 0) return tiles;
        const result = new Uint32Array(tiles.length + extra.length);
        result.set(tiles);
        result.set(extra, tiles.length);
        return result;
    }

    /** The walls and map-scene sprites of a floor. Needs no loc models. */
    collectPlacements(scene: Scene, level: number, border: number): MinimapPlacements {
        const walls: number[] = [];
        const sprites: number[] = [];
        const add = (plane: number, sceneX: number, sceneY: number, tag: EntityTag, order: number): void => {
            if (tag === 0n) return;
            const x = sceneX - border;
            const y = sceneY - border;
            const slot = order + (plane === level ? 0 : 3);
            const locType = this.locTypeLoader.load(getIdFromTag(tag));
            if (locType.mapSceneId !== -1) {
                sprites.push(locType.mapSceneId, x, y, locType.sizeX, locType.sizeY, slot);
                return;
            }
            // A wall never leaves its tile, so the square it stands in is enough.
            const inside = x >= 0 && y >= 0 && sceneX < scene.sizeX - border && sceneY < scene.sizeY - border;
            if (!inside || order === 2) return;
            const flags = scene.getLocFlags(plane, sceneX, sceneY, tag);
            const shape = flags & 0x1f;
            const drawn = order === 1
                ? shape === LocModelType.WALL_DIAGONAL
                : shape === LocModelType.WALL || shape === LocModelType.WALL_CORNER ||
                  shape === LocModelType.WALL_RECT_CORNER;
            if (!drawn) return;
            walls.push(x, y, shape,
                ((flags >> 6) & 3) | (isEntityInteractive(tag) ? 4 : 0) | (plane === level ? 0 : 8));
        };
        const addTile = (plane: number, sceneX: number, sceneY: number): void => {
            add(plane, sceneX, sceneY, scene.getWallTag(plane, sceneX, sceneY), 0);
            add(plane, sceneX, sceneY, scene.getLocTag(plane, sceneX, sceneY), 1);
            add(plane, sceneX, sceneY, scene.getFloorDecorationTag(plane, sceneX, sceneY), 2);
        };
        for (let x = 0; x < scene.sizeX; x++) {
            for (let y = 0; y < scene.sizeY; y++) {
                if ((scene.tileRenderFlags[level][x][y] & 0x18) === 0) addTile(level, x, y);
                if (level < 3 && (scene.tileRenderFlags[level + 1][x][y] & 0x8) !== 0) addTile(level + 1, x, y);
            }
        }
        return { walls: Uint8Array.from(walls), sprites: Int16Array.from(sprites) };
    }

    /** The floor as one picture at 4 pixels per tile, for the world map and the map editor. */
    renderMinimap(scene: Scene, level: number): Int32Array {
        const width = scene.sizeX * 4;
        const height = scene.sizeY * 4;
        const spritePixels = SpritePixels.fromDimensions(width, height);
        const pixels = spritePixels.pixels;
        pixels.fill(1);

        for (let tileY = 0; tileY < scene.sizeY; tileY++) {
            let offset = (scene.sizeY - 1 - tileY) * width * 4;

            for (let tileX = 0; tileX < scene.sizeX; tileX++) {
                if ((scene.tileRenderFlags[level][tileX][tileY] & 0x18) === 0) {
                    this.drawTile(scene, pixels, offset, width, level, tileX, tileY);
                }

                if (
                    level < 3 &&
                    (scene.tileRenderFlags[level + 1][tileX][tileY] & 0x8) !== 0
                ) {
                    this.drawTile(scene, pixels, offset, width, level + 1, tileX, tileY);
                }

                offset += 4;
            }
        }

        const wallRgb = 0xeeeeee;
        const wallInteractiveRgb = 0xee0000;

        spritePixels.setRaster();

        for (let tileX = 0; tileX < scene.sizeX; tileX++) {
            for (let tileY = 0; tileY < scene.sizeY; tileY++) {
                if ((scene.tileRenderFlags[level][tileX][tileY] & 0x18) === 0) {
                    this.drawLoc(
                        scene,
                        pixels,
                        width,
                        level,
                        tileX,
                        tileY,
                        wallRgb,
                        wallInteractiveRgb,
                    );
                }

                if (
                    level < 3 &&
                    (scene.tileRenderFlags[level + 1][tileX][tileY] & 0x8) !== 0
                ) {
                    this.drawLoc(
                        scene,
                        pixels,
                        width,
                        level + 1,
                        tileX,
                        tileY,
                        wallRgb,
                        wallInteractiveRgb,
                    );
                }
            }
        }

        return spritePixels.pixels;
    }

    drawTile(
        scene: Scene,
        pixels: Int32Array,
        offset: number,
        width: number,
        level: number,
        tileX: number,
        tileY: number,
    ): void {
        const tile = scene.tiles[level][tileX][tileY];
        if (!tile || !tile.tileModel) {
            return;
        }

        const model = tile.tileModel;
        const underlayRgb = model.underlayRgb;
        const overlayRgb = model.overlayRgb;
        // const overlayRgb = 0;
        const shape2d = tileShape2D[model.shape];
        const rot2d = tileRotation2D[model.rotation];

        let index = 0;
        if (underlayRgb !== 0) {
            for (let i = 0; i < 4; i++) {
                const rgb0 = shape2d[rot2d[index++]] === 0 ? underlayRgb : overlayRgb;
                const rgb1 = shape2d[rot2d[index++]] === 0 ? underlayRgb : overlayRgb;
                const rgb2 = shape2d[rot2d[index++]] === 0 ? underlayRgb : overlayRgb;
                const rgb3 = shape2d[rot2d[index++]] === 0 ? underlayRgb : overlayRgb;
                pixels[offset] = rgb0;
                pixels[offset + 1] = rgb1;
                pixels[offset + 2] = rgb2;
                pixels[offset + 3] = rgb3;
                offset += width;
            }
        } else {
            for (let i = 0; i < 4; i++) {
                if (shape2d[rot2d[index++]] !== 0) {
                    pixels[offset] = overlayRgb;
                }

                if (shape2d[rot2d[index++]] !== 0) {
                    pixels[offset + 1] = overlayRgb;
                }

                if (shape2d[rot2d[index++]] !== 0) {
                    pixels[offset + 2] = overlayRgb;
                }

                if (shape2d[rot2d[index++]] !== 0) {
                    pixels[offset + 3] = overlayRgb;
                }

                offset += width;
            }
        }
    }

    drawLoc(
        scene: Scene,
        pixels: Int32Array,
        width: number,
        level: number,
        tileX: number,
        tileY: number,
        wallRgb: number,
        wallInteractiveRgb: number,
    ): void {
        const wallTag = scene.getWallTag(level, tileX, tileY);
        if (wallTag !== 0n) {
            const locFlags = scene.getLocFlags(level, tileX, tileY, wallTag);
            const rotation = (locFlags >> 6) & 0x3;
            const type = locFlags & 0x1f;

            const locId = getIdFromTag(wallTag);
            const locType = this.locTypeLoader.load(locId);

            if (locType.mapSceneId !== -1) {
                const mapScene = this.mapScenes[locType.mapSceneId];
                if (mapScene) {
                    const x = ((locType.sizeX * 4 - mapScene.subWidth) / 2) | 0;
                    const y = ((locType.sizeY * 4 - mapScene.subHeight) / 2) | 0;
                    mapScene.drawAt(tileX * 4 + x, y + (scene.sizeY - tileY - locType.sizeY) * 4);
                }
            } else {
                let rgb = wallRgb;
                if (isEntityInteractive(wallTag)) {
                    rgb = wallInteractiveRgb;
                }

                const offset = tileX * 4 + (scene.sizeY - 1 - tileY) * width * 4;
                if (type === LocModelType.WALL || type === LocModelType.WALL_CORNER) {
                    if (rotation === 0) {
                        pixels[offset] = rgb;
                        pixels[offset + width] = rgb;
                        pixels[offset + width * 2] = rgb;
                        pixels[offset + width * 3] = rgb;
                    } else if (rotation === 1) {
                        pixels[offset] = rgb;
                        pixels[offset + 1] = rgb;
                        pixels[offset + 2] = rgb;
                        pixels[offset + 3] = rgb;
                    } else if (rotation === 2) {
                        pixels[offset + 3] = rgb;
                        pixels[offset + width + 3] = rgb;
                        pixels[offset + width * 2 + 3] = rgb;
                        pixels[offset + width * 3 + 3] = rgb;
                    } else if (rotation === 3) {
                        pixels[offset + width * 3] = rgb;
                        pixels[offset + width * 3 + 1] = rgb;
                        pixels[offset + width * 3 + 2] = rgb;
                        pixels[offset + width * 3 + 3] = rgb;
                    }
                }

                if (type === LocModelType.WALL_RECT_CORNER) {
                    if (rotation === 0) {
                        pixels[offset] = rgb;
                    } else if (rotation === 1) {
                        pixels[offset + 3] = rgb;
                    } else if (rotation === 2) {
                        pixels[offset + width * 3 + 3] = rgb;
                    } else if (rotation === 3) {
                        pixels[offset + width * 3] = rgb;
                    }
                }

                if (type === LocModelType.WALL_CORNER) {
                    if (rotation === 3) {
                        pixels[offset] = rgb;
                        pixels[offset + width] = rgb;
                        pixels[offset + width * 2] = rgb;
                        pixels[offset + width * 3] = rgb;
                    } else if (rotation === 0) {
                        pixels[offset] = rgb;
                        pixels[offset + 1] = rgb;
                        pixels[offset + 2] = rgb;
                        pixels[offset + 3] = rgb;
                    } else if (rotation === 1) {
                        pixels[offset + 3] = rgb;
                        pixels[offset + width + 3] = rgb;
                        pixels[offset + width * 2 + 3] = rgb;
                        pixels[offset + width * 3 + 3] = rgb;
                    } else if (rotation === 2) {
                        pixels[offset + width * 3] = rgb;
                        pixels[offset + width * 3 + 1] = rgb;
                        pixels[offset + width * 3 + 2] = rgb;
                        pixels[offset + width * 3 + 3] = rgb;
                    }
                }
            }
        }

        const locTag = scene.getLocTag(level, tileX, tileY);
        if (locTag !== 0n) {
            const locFlags = scene.getLocFlags(level, tileX, tileY, locTag);
            const rotation = (locFlags >> 6) & 0x3;
            const type = locFlags & 0x1f;

            const locId = getIdFromTag(locTag);
            const locType = this.locTypeLoader.load(locId);

            if (locType.mapSceneId !== -1) {
                const mapScene = this.mapScenes[locType.mapSceneId];
                if (mapScene) {
                    const x = ((locType.sizeX * 4 - mapScene.subWidth) / 2) | 0;
                    const y = ((locType.sizeY * 4 - mapScene.subHeight) / 2) | 0;
                    mapScene.drawAt(tileX * 4 + x, (scene.sizeY - tileY - locType.sizeY) * 4 + y);
                }
            } else if (type === LocModelType.WALL_DIAGONAL) {
                let rgb = wallRgb;
                if (isEntityInteractive(locTag)) {
                    rgb = wallInteractiveRgb;
                }

                const offset = tileX * 4 + (scene.sizeY - 1 - tileY) * width * 4;
                if (rotation !== 0 && rotation !== 2) {
                    pixels[offset] = rgb;
                    pixels[offset + width + 1] = rgb;
                    pixels[offset + width * 2 + 2] = rgb;
                    pixels[offset + width * 3 + 3] = rgb;
                } else {
                    pixels[offset + width * 3] = rgb;
                    pixels[offset + width * 2 + 1] = rgb;
                    pixels[offset + width + 2] = rgb;
                    pixels[offset + 3] = rgb;
                }
            }
        }

        const floorDecorationTag = scene.getFloorDecorationTag(level, tileX, tileY);
        if (floorDecorationTag !== 0n) {
            const locId = getIdFromTag(floorDecorationTag);
            const locType = this.locTypeLoader.load(locId);

            if (locType.mapSceneId !== -1) {
                const mapScene = this.mapScenes[locType.mapSceneId];
                if (mapScene) {
                    const x = ((locType.sizeX * 4 - mapScene.subWidth) / 2) | 0;
                    const y = ((locType.sizeY * 4 - mapScene.subHeight) / 2) | 0;
                    mapScene.drawAt(tileX * 4 + x, y + (scene.sizeY - tileY - locType.sizeY) * 4);
                }
            }
        }
    }
}
