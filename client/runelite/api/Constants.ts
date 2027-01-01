/*
 * Copyright (c) 2018, Lotto <https://github.com/devLotto>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *   list of conditions and the following disclaimer.
 *
 * 2. Redistributions in binary form must reproduce the above copyright notice,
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

/** RuneLite's numbers about the game. */
export const Constants = {
    /**
     * The original width of the game when running in fixed mode.
     */
    GAME_FIXED_WIDTH: 765,

    /**
     * The original height of the game when running in fixed mode.
     */
    GAME_FIXED_HEIGHT: 503,

    /**
     * The width and height of the game in fixed mode.
     */
    GAME_FIXED_SIZE: { width: 765, height: 503 },

    /**
     * The aspect ratio of the game when running in fixed mode.
     */
    GAME_FIXED_ASPECT_RATIO: 765 / 503,

    /**
     * The default camera zoom value.
     */
    CLIENT_DEFAULT_ZOOM: 512,

    /**
     * The width and length of a chunk (8x8 tiles).
     */
    CHUNK_SIZE: 8,

    /**
     * The width and length of a map region (64x64 tiles).
     */
    REGION_SIZE: 64,

    /**
     * The width and length of the scene (13 chunks x 8 tiles).
     */
    SCENE_SIZE: 104,

    /**
     * Size of the extended scene. To compute the offset to convert from scene coordinate to
     * extended scene coordinate, use (EXTENDED_SCENE_SIZE-SCENE_SIZE)/2.
     * This is RuneLite's number. Our own client loads a scene whose size varies.
     */
    EXTENDED_SCENE_SIZE: 184,

    /**
     * The max allowed plane by the game.
     * This value is exclusive. The plane is set by 2 bits which restricts
     * the plane value to 0-3.
     */
    MAX_Z: 4,

    TILE_FLAG_BRIDGE: 2,
    TILE_FLAG_UNDER_ROOF: 4,
    TILE_FLAG_VIS_BELOW: 8,

    /**
     * Flag for roof removal to remove the roofs above the player's current position.
     */
    ROOF_FLAG_POSITION: 1,

    /**
     * Flag for roof removal to remove the roofs above the currently hovered tile.
     */
    ROOF_FLAG_HOVERED: 2,

    /**
     * Flag for roof removal to remove the roofs above the player's destination tile.
     */
    ROOF_FLAG_DESTINATION: 4,

    /**
     * Flag for roof removal to remove the roofs that are above any tile between the camera and the player.
     */
    ROOF_FLAG_BETWEEN: 8,

    /**
     * The height of the overworld, in tiles. Coordinates above this are in caves and other such zones.
     */
    OVERWORLD_MAX_Y: 4160,

    /**
     * The number of milliseconds in a client tick.
     * This is the length of a single frame when the client is running at
     * the maximum framerate of 50 fps.
     */
    CLIENT_TICK_LENGTH: 20,

    /**
     * The number of milliseconds in a server game tick.
     * This is the length of a single game cycle under ideal conditions.
     * All game-play actions operate within multiples of this duration.
     */
    GAME_TICK_LENGTH: 600,

    /**
     * Width of a standard item sprite
     */
    ITEM_SPRITE_WIDTH: 36,

    /**
     * Height of a standard item sprite
     */
    ITEM_SPRITE_HEIGHT: 32,

    /**
     * High alchemy = shop price * HIGH_ALCHEMY_MULTIPLIER
     *
     * Java has this as a float. As a double, rounding down gives the exact 3/5 of a whole price.
     */
    HIGH_ALCHEMY_MULTIPLIER: 0.6,

    CLICK_ACTION_NONE: 0,
    CLICK_ACTION_WALK: 1,
    CLICK_ACTION_SET_HEADING: 2,
} as const;
