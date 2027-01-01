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
let set: Map<number, IndexedSprite> = new Map();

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
        // Changed by a plugin, it is that plugin's.
        sprite.onChange = () => given.delete(sprite);
        return sprite;
    });
}

/** Takes the icons that aren't the cache's or the world's own. `changed` runs now, and after one of them changes. */
export function setModIcons(icons: readonly (IndexedSprite | null | undefined)[], changed: () => void): void {
    const own = set = new Map<number, IndexedSprite>();
    icons.forEach((icon, place) => {
        if (icon && given.get(icon) !== place) own.set(place, icon);
    });
    const show = () => {
        setPluginModIcons(new Map([...own].map(([place, icon]): [number, PluginModIcon] => [place, {
            get width() {
                return icon.getOriginalWidth();
            },
            get canvas() {
                return (icon as IndexedSpriteImpl).toCanvas();
            },
        }])));
        changed();
    };
    let waiting = false;
    const onChange = () => {
        if (waiting) return;
        waiting = true;
        // Once for all a plugin changes together.
        queueMicrotask(() => {
            waiting = false;
            if (set === own) show();
        });
    };
    for (const icon of own.values()) (icon as IndexedSpriteImpl).onChange = onChange;
    show();
}
