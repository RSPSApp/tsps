import type { IndexedSprite } from "@runelite/api/IndexedSprite";
import { getWorldModIconSizes, setPluginModIcons, type PluginModIcon } from "../../common/gamemode/GamemodeContentStore";
import type { SpriteIndex } from "@runelite/api/Client";
import { SpriteLoader } from "../../rs/sprite/SpriteLoader";
import { IndexedSpriteImpl } from "./IndexedSpriteImpl";

/** Frames a world can send icons for (GamemodeContentStore). Plugins add theirs after these, so the two never mix. */
const WORLD_ICONS = 256;

/** The icons of the cache and the world, by the place they were given out for. */
const given = new WeakMap<IndexedSprite, number>();
/** What plugins set, by place. */
let set = new Map<number, IndexedSprite>();

/** Every chat icon, `<img=N>` being the one at N. A place without one has an empty sprite. */
export function modIcons(sprites: SpriteIndex | null): IndexedSprite[] {
    const cache = (sprites && SpriteLoader.loadIntoIndexedSprites(sprites, sprites.getArchiveId("mod_icons"))) || [];
    const world = getWorldModIconSizes();
    return Array.from({ length: Math.max(WORLD_ICONS, cache.length, ...[...set.keys()].map((place) => place + 1)) }, (_, place) => {
        const own = set.get(place);
        if (own) return own;
        const size = world.get(place), sprite = new IndexedSpriteImpl(size ? undefined : cache[place]);
        // A world's icon can have more colours than a sprite, so only its size is told.
        if (size) {
            sprite.setOriginalWidth(size.width);
            sprite.setOriginalHeight(size.height);
        }
        given.set(sprite, place);
        return sprite;
    });
}

/** Takes the icons that aren't the cache's or the world's own. `changed` runs now, and when one of them changes. */
export function setModIcons(icons: readonly (IndexedSprite | null | undefined)[], changed: () => void): void {
    set = new Map();
    const drawn = new Map<number, PluginModIcon>();
    const show = () => {
        setPluginModIcons(drawn);
        changed();
    };
    icons.forEach((icon, place) => {
        if (!icon || given.get(icon) === place) return;
        set.set(place, icon);
        const draw = () => {
            let canvas: HTMLCanvasElement | undefined;
            drawn.set(place, {
                get width() {
                    return icon.getOriginalWidth();
                },
                get canvas() {
                    return icon.getOriginalWidth() && icon.getOriginalHeight() ? (canvas ??= (icon as IndexedSpriteImpl).toCanvas()) : undefined;
                },
            });
        };
        draw();
        (icon as IndexedSpriteImpl).onChange = () => {
            if (set.get(place) !== icon) return;
            draw();
            show();
        };
    });
    show();
}
