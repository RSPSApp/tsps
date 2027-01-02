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

/** What a tile's collision flags say. A wall's flag is on the tiles at both sides of it. */
export const CollisionDataFlag = {
    BLOCK_MOVEMENT_NORTH_WEST: 0x1,
    BLOCK_MOVEMENT_NORTH: 0x2,
    BLOCK_MOVEMENT_NORTH_EAST: 0x4,
    BLOCK_MOVEMENT_EAST: 0x8,
    BLOCK_MOVEMENT_SOUTH_EAST: 0x10,
    BLOCK_MOVEMENT_SOUTH: 0x20,
    BLOCK_MOVEMENT_SOUTH_WEST: 0x40,
    BLOCK_MOVEMENT_WEST: 0x80,

    BLOCK_MOVEMENT_OBJECT: 0x100,
    BLOCK_MOVEMENT_FLOOR_DECORATION: 0x40000,
    /** Such as water. */
    BLOCK_MOVEMENT_FLOOR: 0x200000,
    /** Any of the three above: nobody can stand here. */
    BLOCK_MOVEMENT_FULL: 0x240100,

    BLOCK_LINE_OF_SIGHT_NORTH: 0x400,
    BLOCK_LINE_OF_SIGHT_EAST: 0x1000,
    BLOCK_LINE_OF_SIGHT_SOUTH: 0x4000,
    BLOCK_LINE_OF_SIGHT_WEST: 0x10000,
    BLOCK_LINE_OF_SIGHT_FULL: 0x20000,
};
