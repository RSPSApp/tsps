/*
 * Copyright (c) 2021, Adam <Adam@sigterm.info>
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
import type { NPC } from "@runelite/api/Client";
import { Color } from "@runelite/awt/Color";

interface Fields {
    npc?: NPC;
    highlightColor?: Color;
    fillColor: Color;
    hull: boolean;
    tile: boolean;
    trueTile: boolean;
    swTile: boolean;
    swTrueTile: boolean;
    outline: boolean;
    name: boolean;
    nameOnMinimap: boolean;
    borderWidth: number;
    outlineFeather: number;
    render: ((npc: NPC) => boolean) | null;
}

/** RuneLite's HighlightedNpc: how `NpcOverlayService` marks an NPC, made with `builder()`. */
export class HighlightedNpc {
    constructor(private readonly npc: NPC, private readonly highlightColor: Color, private readonly fields: Readonly<Fields>) {}

    static builder(): HighlightedNpcBuilder {
        return new HighlightedNpcBuilder();
    }

    getNpc(): NPC {
        return this.npc;
    }

    getHighlightColor(): Color {
        return this.highlightColor;
    }

    getFillColor(): Color {
        return this.fields.fillColor;
    }

    isHull(): boolean {
        return this.fields.hull;
    }

    isTile(): boolean {
        return this.fields.tile;
    }

    isTrueTile(): boolean {
        return this.fields.trueTile;
    }

    isSwTile(): boolean {
        return this.fields.swTile;
    }

    isSwTrueTile(): boolean {
        return this.fields.swTrueTile;
    }

    isOutline(): boolean {
        return this.fields.outline;
    }

    isName(): boolean {
        return this.fields.name;
    }

    isNameOnMinimap(): boolean {
        return this.fields.nameOnMinimap;
    }

    getBorderWidth(): number {
        return this.fields.borderWidth;
    }

    getOutlineFeather(): number {
        return this.fields.outlineFeather;
    }

    getRender(): ((npc: NPC) => boolean) | null {
        return this.fields.render;
    }
}

class HighlightedNpcBuilder {
    private readonly fields: Fields = {
        fillColor: new Color(0, 0, 0, 50), hull: false, tile: false, trueTile: false, swTile: false, swTrueTile: false,
        outline: false, name: false, nameOnMinimap: false, borderWidth: 2, outlineFeather: 0, render: null,
    };

    npc(npc: NPC): this {
        return this.set("npc", npc);
    }

    highlightColor(color: Color): this {
        return this.set("highlightColor", color);
    }

    fillColor(color: Color): this {
        return this.set("fillColor", color);
    }

    /** Around its model. */
    hull(shown: boolean): this {
        return this.set("hull", shown);
    }

    /** The tiles under where it is drawn. */
    tile(shown: boolean): this {
        return this.set("tile", shown);
    }

    /** The tiles the server has it on. */
    trueTile(shown: boolean): this {
        return this.set("trueTile", shown);
    }

    /** Only the south-west one of the tiles. */
    swTile(shown: boolean): this {
        return this.set("swTile", shown);
    }

    swTrueTile(shown: boolean): this {
        return this.set("swTrueTile", shown);
    }

    outline(shown: boolean): this {
        return this.set("outline", shown);
    }

    name(shown: boolean): this {
        return this.set("name", shown);
    }

    nameOnMinimap(shown: boolean): this {
        return this.set("nameOnMinimap", shown);
    }

    borderWidth(width: number): this {
        return this.set("borderWidth", width);
    }

    outlineFeather(feather: number): this {
        return this.set("outlineFeather", feather);
    }

    /** Asked at each drawing: it is marked only while this is true. */
    render(shown: (npc: NPC) => boolean): this {
        return this.set("render", shown);
    }

    build(): HighlightedNpc {
        const { npc, highlightColor } = this.fields;
        if (!npc || !highlightColor) throw new Error("A highlighted NPC needs an npc and a highlightColor");
        return new HighlightedNpc(npc, highlightColor, { ...this.fields });
    }

    private set<K extends keyof Fields>(field: K, value: Fields[K]): this {
        this.fields[field] = value;
        return this;
    }
}
