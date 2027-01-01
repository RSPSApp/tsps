import type { Color } from "@runelite/awt/Color";
import type { Actor } from "@runelite/api/Client";
import type { TileObject } from "@runelite/api/TileObject";
import type { ClientPlugin, LocOutline, NpcOutline, WidgetOverlay } from "../../../../../game/plugins/ClientPluginManager";
import { NpcImpl } from "../../../../impl/ActorImpl";
import { TileObjectImpl } from "../../../../impl/TileObjectImpl";

const MAX_OUTLINE_WIDTH = 50;
const MAX_FEATHER = 4;

/**
 * RuneLite's ModelOutlineRenderer (`inject(ModelOutlineRenderer)`): an overlay calls
 * `drawOutline` from its `render` for everything it wants outlined.
 *
 * The scene is drawn before the overlays, so the renderer draws the outlines with the next frame,
 * around the models as they are then, and repeats them until the overlays render again.
 */
export class ModelOutlineRenderer implements ClientPlugin {
    private readonly npcs = new Map<string, { npc: NpcImpl; style: Style }>();
    private readonly locs = new Map<string, LocOutline>();

    /**
     * Outlines an NPC or object.
     * @param outlineWidth in canvas pixels, 50 at most; nothing is drawn below 1
     * @param feather how much of it fades out, from 0 (a hard edge) to 4 (all of it)
     */
    drawOutline(target: Actor | TileObject, outlineWidth: number, color: Color, feather: number): void {
        const width = Math.min(Math.trunc(outlineWidth), MAX_OUTLINE_WIDTH);
        if (!(width > 0) || color.getAlpha() === 0) return;
        const style: Style = {
            color: color.getRGB() & 0xffffff,
            alpha: color.getAlpha() / 255,
            width,
            feather: Math.max(0, Math.min(Math.trunc(feather), MAX_FEATHER)),
        };
        // An overlay can render more than once for a frame.
        const look = `${color.getRGB()}:${width}:${style.feather}`;
        if (target instanceof NpcImpl) {
            this.npcs.set(`${target.slot}:${look}`, { npc: target, style });
        } else if (target instanceof TileObjectImpl) {
            const { id, tileX, tileY, plane, shape, rotation } = target.loc;
            this.locs.set(`${id}:${tileX}:${tileY}:${plane}:${shape}:${rotation}:${look}`, { loc: target.loc, worldView: target.worldView, ...style });
        }
    }

    /** For the client: the overlays are about to render, so what they drew before is over. */
    widgetOverlays(): WidgetOverlay[] {
        this.clear();
        return [];
    }

    /** For the client: the scene is left, and no overlay renders until the next. */
    clear(): void {
        this.npcs.clear();
        this.locs.clear();
    }

    npcOutlines(): NpcOutline[] {
        return [...this.npcs.values()]
            .filter(({ npc }) => !npc.isDespawned())
            .map(({ npc, style }) => ({ ecsId: npc.slot, serverId: npc.getIndex(), ...style }));
    }

    locOutlines(): LocOutline[] {
        return [...this.locs.values()];
    }
}

type Style = Required<Pick<NpcOutline, "color" | "alpha" | "width" | "feather">>;
