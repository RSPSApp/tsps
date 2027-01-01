/*
 * Copyright (c) 2018, James Swindle <wilingua@gmail.com>
 * Copyright (c) 2018, Adam <Adam@sigterm.info>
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
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Dimension } from "@runelite/awt/Shapes";
import { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { OverlayLayer } from "@runelite/client/ui/overlay/OverlayLayer";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { OverlayUtil } from "@runelite/client/ui/overlay/OverlayUtil";
import { Text } from "@runelite/client/util/Text";
import type { HighlightedNpc } from "./HighlightedNpc";
import { isShown, UNDER_PLUGINS } from "./NpcOverlay";

/** Marks NPCs on the minimap, for NpcOverlayService. */
export class NpcMinimapOverlay extends Overlay {
    constructor(private readonly highlightedNpcs: ReadonlyMap<NPC, HighlightedNpc>) {
        super("NpcMinimapOverlay", OverlayPosition.DYNAMIC);
        this.setLayer(OverlayLayer.ABOVE_WIDGETS);
        this.setPriority(UNDER_PLUGINS);
    }

    render(graphics: Graphics2D): Dimension | null {
        for (const highlighted of this.highlightedNpcs.values()) {
            const npc = highlighted.getNpc(), at = isShown(highlighted) ? npc.getMinimapLocation() : null;
            if (!at) continue;
            const color = highlighted.getHighlightColor(), name = highlighted.isNameOnMinimap() && npc.getName();
            OverlayUtil.renderMinimapLocation(graphics, at, color);
            if (name) OverlayUtil.renderTextLocation(graphics, at, Text.removeTags(name), color);
        }
        return null;
    }
}
