import fs from "node:fs";
import path from "node:path";
import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import { SpriteLoader } from "../../../../../rs/sprite/SpriteLoader";
import type { HdpsUiAssets, HdpsUiSprite } from "../../src/HdpsUiThemeData";
import { spriteInfo } from "./HdosUiCacheSprites";
import { readRuneLite2010Effects } from "./RuneLite2010Effects";

// Modern orb variants retain the housing treatment of the shared data orb.
const NATIVE_ORB_FRAMES = [2138, 3517] as const; // Small frame, small frame hovered
const FLASHING_ORB_FRAME = 2140;

function readGameframe(directory: string, target: CacheIndex): HdpsUiSprite[] {
    const source = path.join(directory, "2010");
    const sprites: HdpsUiSprite[] = [];
    for (const file of fs.readdirSync(source, { withFileTypes: true })) {
        // RuneLite names these images with the live SpriteOverride IDs.
        if (!file.isFile() || !/^(0|[1-9]\d*)\.png$/.test(file.name)) continue;
        const id = Number(path.basename(file.name, ".png"));
        if (!Number.isSafeInteger(id) || !target.archiveExists(id)) continue;
        const png = fs.readFileSync(path.join(source, file.name));
        const size = spriteInfo(png);
        if (!size) throw new Error(`Invalid RuneLite 2010 sprite ${file.name}`);
        const original = SpriteLoader.loadIntoIndexedSprite(target, id);
        // Small offsets are part of the pre-EoC art. A substantially different
        // canvas indicates a different target role or a different gameframe.
        if (!original || Math.abs(original.width - size.width) > 5 || Math.abs(original.height - size.height) > 5) continue;
        sprites.push({ id, ...size, data: png.toString("base64") });
    }
    if (sprites.length === 0) throw new Error("No RuneLite 2010 sprites match the target cache");
    return sprites;
}

/** Preserve historical art for roles not touched by Interface Styles. */
export function mergeRuneLite2010Ui(bundle: HdpsUiAssets, directory: string, targetSprites: CacheIndex): number {
    const gameframe = readGameframe(directory, targetSprites);
    const effects = readRuneLite2010Effects(directory, targetSprites);
    const themes = bundle.uiThemes ?? [];
    const existing = themes.find(theme => theme.id === "2010");
    const sprites = new Map(existing?.sprites.map(row => [row.id, row]));
    for (const sprite of gameframe) sprites.set(sprite.id, sprite);
    const native = themes.find(theme => theme.id === "default");
    const faithful = themes.find(theme => theme.id === "2008");
    for (const id of NATIVE_ORB_FRAMES) {
        const sprite = native?.sprites.find(row => row.id === id);
        if (sprite) sprites.set(id, sprite);
    }
    const flashing = faithful?.sprites.find(row => row.id === FLASHING_ORB_FRAME);
    if (flashing) sprites.set(flashing.id, flashing);

    const theme = { id: "2010", name: "2010", widgets: [], ...existing, ...effects,
        sprites: [...sprites.values()].sort((a, b) => a.id - b.id) };
    bundle.uiThemes = [...themes.filter(row => row.id !== theme.id), theme];
    return gameframe.length;
}
