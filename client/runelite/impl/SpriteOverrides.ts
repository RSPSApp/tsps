import type { SpritePixels } from "@runelite/api/SpritePixels";
import { pendingImage } from "@runelite/client/util/AsyncBufferedImage";
import { setDrawnSpriteOverride } from "../../widgets/gl/spriteOverrides";
import type { SpritePixelsImpl } from "./SpritePixelsImpl";

/** What `client.getSpriteOverrides()` gives: a plugin's change to it shows at once. */
class SpriteOverrides extends Map<number, SpritePixels> {
    override set(id: number, pixels: SpritePixels): this {
        const sprite = pixels as SpritePixelsImpl;
        super.set(id, pixels);
        const pending = pendingImage(sprite.toBufferedImage());
        // The game's own picture until the plugin's has loaded.
        setDrawnSpriteOverride(id, pending ? undefined : sprite.drawn());
        pending?.onLoaded(() => {
            if (this.get(id) === pixels) setDrawnSpriteOverride(id, sprite.drawn());
        });
        return this;
    }

    override delete(id: number): boolean {
        setDrawnSpriteOverride(id, undefined);
        return super.delete(id);
    }

    override clear(): void {
        for (const id of [...this.keys()]) this.delete(id);
    }
}

export const spriteOverrides: Map<number, SpritePixels> = new SpriteOverrides();
