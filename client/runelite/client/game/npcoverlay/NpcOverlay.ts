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
import type { Client, NPC } from "@runelite/api/Client";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import * as VarbitID from "@runelite/api/gameval/VarbitID";
import { Perspective, type PerspectiveClient } from "@runelite/api/Perspective";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Dimension, Shape } from "@runelite/awt/Shapes";
import type { ModelOutlineRenderer } from "@runelite/client/ui/overlay/outline/ModelOutlineRenderer";
import { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { OverlayLayer } from "@runelite/client/ui/overlay/OverlayLayer";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { OverlayUtil } from "@runelite/client/ui/overlay/OverlayUtil";
import { Text } from "@runelite/client/util/Text";
import type { HighlightedNpc } from "./HighlightedNpc";

/** RuneLite adds its overlays before any plugin does, so they lie under those of plugins. */
export const UNDER_PLUGINS = Overlay.PRIORITY_DEFAULT - 0.01;

/** Whether the NPC is to be marked now. */
export function isShown(highlighted: HighlightedNpc): boolean {
    const npc = highlighted.getNpc();
    return npc.getTransformedComposition()?.isInteractible() === true && (highlighted.getRender()?.(npc) ?? true);
}

/** Marks NPCs in the scene, for NpcOverlayService. */
export class NpcOverlay extends Overlay {
    constructor(
        private readonly client: Client,
        private readonly scene: PerspectiveClient,
        private readonly outlines: ModelOutlineRenderer,
        private readonly highlightedNpcs: ReadonlyMap<NPC, HighlightedNpc>,
    ) {
        super("NpcOverlay", OverlayPosition.DYNAMIC);
        this.setLayer(OverlayLayer.ABOVE_SCENE);
        this.setPriority(UNDER_PLUGINS);
    }

    render(graphics: Graphics2D): Dimension | null {
        if (this.client.getVarbitValue(VarbitID.CUTSCENE_STATUS) === 1) return null;
        for (const highlighted of this.highlightedNpcs.values()) if (isShown(highlighted)) this.mark(graphics, highlighted);
        return null;
    }

    private mark(graphics: Graphics2D, highlighted: HighlightedNpc): void {
        const npc = highlighted.getNpc(), color = highlighted.getHighlightColor();
        const draw = (shape: Shape | null) => {
            if (shape) OverlayUtil.renderPolygon(graphics, shape, color, highlighted.getFillColor(), highlighted.getBorderWidth());
        };
        // From the middle of its south-west tile to its own middle.
        const size = npc.getTransformedComposition()?.getSize() ?? 1, half = (size - 1) * 64;
        const onServer = () => LocalPoint.fromWorld(this.client, npc.getWorldLocation());

        if (highlighted.isHull()) draw(npc.getConvexHull());
        if (highlighted.isTile()) draw(npc.getCanvasTilePoly());
        if (highlighted.isTrueTile()) {
            const middle = onServer()?.plus(half, half);
            if (middle) draw(Perspective.getCanvasTileAreaPoly(this.scene, middle, size));
        }
        if (highlighted.isSwTile()) draw(Perspective.getCanvasTilePoly(this.scene, npc.getLocalLocation().plus(-half, -half)));
        if (highlighted.isSwTrueTile()) {
            const tile = onServer();
            if (tile) draw(Perspective.getCanvasTilePoly(this.scene, tile));
        }
        if (highlighted.isOutline()) this.outlines.drawOutline(npc, highlighted.getBorderWidth(), color, highlighted.getOutlineFeather());
        const name = highlighted.isName() && npc.getName();
        if (name) {
            const text = Text.removeTags(name), at = npc.getCanvasTextLocation(graphics, text, npc.getLogicalHeight() + 40);
            if (at) OverlayUtil.renderTextLocation(graphics, at, text, color);
        }
    }
}
