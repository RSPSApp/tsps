import { deflateSync } from "node:zlib";
import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import type { IndexedSprite } from "../../../../../rs/sprite/IndexedSprite";
import { SpriteLoader } from "../../../../../rs/sprite/SpriteLoader";
import { crc32 } from "../../../../../rs/util/Crc32";
import type { HdpsUiSprite, HdpsUiThemeData } from "../../src/HdpsUiThemeData";

const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const NATIVE_PNG = 0xcafef00b;

export function spriteInfo(png: Buffer): Pick<HdpsUiSprite, "width" | "height"> | undefined {
    if (png.length < 24 || png.length > 4 * 1024 * 1024 || !png.subarray(0, 8).equals(PNG_SIGNATURE) ||
        png.toString("ascii", 12, 16) !== "IHDR") return undefined;
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    return validDimensions(width, height) ? { width, height } : undefined;
}

function validDimensions(width: number, height: number): boolean {
    return width > 0 && height > 0 && width <= 2048 && height <= 2048;
}

function chunk(name: string, data: Buffer): Buffer {
    const bytes = Buffer.allocUnsafe(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(name, 4, 4, "ascii");
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, data.length + 8)) >>> 0, data.length + 8);
    return bytes;
}

function spritePixel(sprite: IndexedSprite, x: number, y: number): number {
    x -= sprite.xOffset;
    y -= sprite.yOffset;
    if (x < 0 || y < 0 || x >= sprite.subWidth || y >= sprite.subHeight) return 0;
    const offset = y * sprite.subWidth + x;
    const index = sprite.pixels[offset];
    const alpha = sprite.alpha?.[offset] ?? (index ? 255 : 0);
    return alpha ? (alpha << 24) | sprite.palette[index] : 0;
}

type PixelSampler = (x: number, y: number) => number;

function encodePixels(width: number, height: number, sample: PixelSampler): Buffer {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 6;
    const stride = width * 4 + 1;
    const pixels = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const color = sample(x, y);
        const offset = y * stride + 1 + x * 4;
        pixels[offset] = color >>> 16;
        pixels[offset + 1] = color >>> 8;
        pixels[offset + 2] = color;
        pixels[offset + 3] = color >>> 24;
    }
    return Buffer.concat([PNG_SIGNATURE, chunk("IHDR", header), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}

function encodeSprite(sprite: IndexedSprite, width = sprite.width, height = sprite.height): Buffer | undefined {
    if (!validDimensions(width, height) || !validDimensions(sprite.width, sprite.height) || sprite.xOffset < 0 || sprite.yOffset < 0 ||
        sprite.xOffset + sprite.subWidth > sprite.width || sprite.yOffset + sprite.subHeight > sprite.height) return undefined;
    const left = Math.round((width - sprite.width) / 2), top = Math.round((height - sprite.height) / 2);
    return encodePixels(width, height, (x, y) => spritePixel(sprite, x - left, y - top));
}

function spriteFile(index: CacheIndex, id: number): Buffer | undefined {
    const file = index.getFile(id, 0)?.data;
    return file ? Buffer.from(file.buffer, file.byteOffset, file.byteLength) : undefined;
}

function singlePaletteSprite(index: CacheIndex, id: number, raw: Buffer): IndexedSprite | undefined {
    if (raw.length < 15 || raw.readUInt16BE(raw.length - 2) !== 1 || !validDimensions(raw.readUInt16BE(raw.length - 15), raw.readUInt16BE(raw.length - 13))) return undefined;
    return SpriteLoader.loadIntoIndexedSprite(index, id);
}

export function readHdosDefaultUiTheme(native: CacheIndex, target: CacheIndex, mapping: Int8Array): HdpsUiThemeData {
    const bytes = new DataView(mapping.buffer, mapping.byteOffset, mapping.byteLength);
    if (bytes.byteLength < 2 || bytes.byteLength !== 2 + bytes.getUint16(0) * 4) throw new Error("Invalid HDOS sprite mapping");
    const sprites: HdpsUiSprite[] = [];
    for (let offset = 2; offset < bytes.byteLength; offset += 4) {
        const id = bytes.getUint16(offset), source = bytes.getUint16(offset + 2);
        if (!target.archiveExists(id) || !native.archiveExists(source)) continue;
        try {
            const raw = spriteFile(native, source);
            if (!raw || raw.length < 4) continue;
            const palette = raw.readUInt32BE() === NATIVE_PNG ? undefined : singlePaletteSprite(native, source, raw);
            const png = raw.readUInt32BE() === NATIVE_PNG ? raw.subarray(4) : palette && encodeSprite(palette);
            const size = png && spriteInfo(png);
            if (png && size) sprites.push({ id, ...size, data: png.toString("base64") });
        } catch { /* A bad sprite leaves its existing client asset visible. */ }
    }
    return { id: "default", name: "Default HDPS", sprites: sprites.sort((a, b) => a.id - b.id), widgets: [] };
}

const HISTORICAL_TAB_LABELS = [
    ["tab/combat", "Combat Styles"], ["tab/stats", "Stats"], ["options/quests_icon", "Quest List"],
    ["tab/inventory", "Inventory"], ["tab/equipment", "Worn Equipment"], ["tab/prayer", "Prayer List"],
    ["options/spell_book_icon", "Magic Spellbook"], ["options/channels_icon", "Clan Chat"],
    ["options/friends_icon", "Friends List"], ["tab/options", "Options"], ["tab/emotes", "Emotes"],
    ["tab/music", "Music Player"],
] as const;

interface HistoricalWidgetSprite { id: number; bytes: Buffer; parent: number; x: number; y: number; width: number; height: number }

function historicalTabSprites(interfaces: CacheIndex, mapping: ReadonlyMap<string, string>): Map<number, number> {
    const result = new Map<number, number>();
    const group = interfaces.getArchiveId("toplevel");
    if (group < 0) return result;
    const sprites = [...interfaceSprites(interfaces, group).values()];
    for (const [resource, label] of HISTORICAL_TAB_LABELS) {
        const target = Number(mapping.get(resource));
        if (!Number.isInteger(target)) continue;
        const button = sprites.find(row => row.bytes.includes(Buffer.from(`${label}\0`, "ascii"), 29));
        if (!button) continue;
        // The historical icon is a separate smaller graphic inside its labelled tab button.
        const glyphs = sprites.filter(row => row !== button && row.parent === button.parent && row.id >= 0 && row.id !== button.id &&
            row.width <= button.width && row.height <= button.height && row.x + row.width / 2 >= button.x &&
            row.x + row.width / 2 < button.x + button.width && row.y + row.height / 2 >= button.y &&
            row.y + row.height / 2 < button.y + button.height);
        if (glyphs.length === 1) result.set(target, glyphs[0].id);
        if (button.width <= 30 && button.height === 37) {
            for (const name of ["top_left", "top_right", "bottom_left", "bottom_right", "middle"]) {
                const targetButton = Number(mapping.get(`tab/stone_${name}_selected`));
                if (Number.isInteger(targetButton)) result.set(targetButton, button.id);
            }
        }
    }
    return result;
}

function interfaceSprites(index: CacheIndex, group: number): Map<number, HistoricalWidgetSprite> {
    const sprites = new Map<number, HistoricalWidgetSprite>();
    for (const child of index.getFileIds(group) ?? []) {
        const bytes = index.getFile(group, child)?.data;
        if (!bytes || bytes.length < 30 || bytes[0] !== -1 || bytes[1] !== 5) continue;
        const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        sprites.set(child, { id: data.readInt32BE(19), bytes: data, parent: data.readUInt16BE(16), x: data.readInt16BE(4),
            y: data.readInt16BE(6), width: data.readUInt16BE(8), height: data.readUInt16BE(10) });
    }
    return sprites;
}

function stretched(sprite: IndexedSprite, width: number, height: number): PixelSampler {
    return (x, y) => spritePixel(sprite, Math.floor((x + 0.5) * sprite.width / width), Math.floor((y + 0.5) * sprite.height / height));
}

// Frame art sits above the minimap and compass. Keep the current widget's openings
// when transferring color from a period frame whose cutouts were in different places.
function withStockAlpha(original: IndexedSprite, sample: PixelSampler): PixelSampler {
    return (x, y) => {
        const stock = spritePixel(original, x, y);
        if (!stock) return 0;
        const historical = sample(x, y);
        return historical ? (stock & 0xff000000) | (historical & 0xffffff) : stock;
    };
}

/** The revision 614 gameframe roles are read from the actual 2010 widget groups.
 *  Separate artwork is composed for the present-day coordinates and tab count.
 */
function historicalGameframe(source: CacheIndex, interfaces: CacheIndex, target: CacheIndex,
    mapping: ReadonlyMap<string, string>): Map<number, HdpsUiSprite> {
    const sprites = new Map<number, HdpsUiSprite>();
    const fixed = interfaceSprites(interfaces, interfaces.getArchiveId("toplevel"));
    const resize = interfaceSprites(interfaces, interfaces.getArchiveId("toplevel_fullscreen"));
    // These component selectors identify revision 614's layout. Other layouts can
    // still use named sprite matches without picking up unrelated numbered art.
    if (fixed.get(169)?.bytes.readUInt16BE(2) !== 1338 || resize.get(164)?.bytes.readUInt16BE(2) !== 1338 ||
        fixed.get(123)?.bytes.includes(Buffer.from("Combat Styles\0"), 29) !== true ||
        resize.get(36)?.bytes.includes(Buffer.from("Combat Styles\0"), 29) !== true) return sprites;

    const load = (index: CacheIndex, id: number | undefined): IndexedSprite | undefined => {
        if (id === undefined || id < 0 || !index.archiveExists(id)) return undefined;
        const raw = spriteFile(index, id);
        return raw && singlePaletteSprite(index, id, raw);
    };
    const put = (role: string, sourceId: number | undefined, paint?: (old: IndexedSprite, stock: IndexedSprite) => PixelSampler): void => {
        const id = Number(mapping.get(role));
        if (!Number.isInteger(id)) return;
        try {
            const old = load(source, sourceId), stock = load(target, id);
            if (!old || !stock) return;
            const { width, height } = stock;
            const png = encodePixels(width, height, paint?.(old, stock) ?? stretched(old, width, height));
            sprites.set(id, { id, width, height, data: png.toString("base64") });
        } catch { /* Use the current asset if either sprite cannot be decoded. */ }
    };

    const regularTab = fixed.get(114)?.id;
    const activeTab = fixed.get(123)?.id;
    const tabRow = (old: IndexedSprite, stock: IndexedSprite): PixelSampler => {
        // The old tab strip has eight slots. The modern double-row layout has seven.
        const count = 7;
        return (x, y) => {
            const slot = Math.floor(x * count / stock.width);
            const left = Math.ceil(slot * stock.width / count);
            const right = Math.ceil((slot + 1) * stock.width / count);
            return stretched(old, right - left, stock.height)(x - left, y);
        };
    };
    for (const role of ["fixed_mode/tabs_top_row", "fixed_mode/tabs_row_bottom", "resizeable_mode/tabs_top_row", "resizeable_mode/tabs_bottom_row"])
        put(role, regularTab, tabRow);
    put("resizeable_mode/tab_stone_middle", regularTab);
    put("resizeable_mode/tab_stone_middle_selected", activeTab);
    for (const corner of ["top_left", "top_right", "bottom_left", "bottom_right", "middle"])
        put(`tab/stone_${corner}_selected`, activeTab);

    put("fixed_mode/side_panel_background", fixed.get(191)?.id);
    put("resizeable_mode/side_panel_background", resize.get(105)?.id);
    put("other/old_school_mode_side_panel_edge_left_upper", fixed.get(166)?.id);
    put("other/old_school_mode_side_panel_edge_left_lower", fixed.get(167)?.id);
    put("other/old_school_mode_side_panel_edge_right", fixed.get(160)?.id);
    put("resizeable_mode/side_panel_edge_left", fixed.get(160)?.id);
    put("resizeable_mode/side_panel_edge_right", fixed.get(160)?.id);

    put("fixed_mode/minimap_and_compass_frame", fixed.get(172)?.id, (old, stock) =>
        // Align the old 152px map aperture to the current 145px aperture inside the cropped frame.
        withStockAlpha(stock, (x, y) => spritePixel(old, Math.round(35 + (x - 25) * 152 / 145), y)));
    put("fixed_mode/minimap_frame_bottom", fixed.get(174)?.id, (old, stock) =>
        withStockAlpha(stock, stretched(old, stock.width, stock.height)));
    put("resizeable_mode/minimap_and_compass_frame", resize.get(165)?.id, (old, stock) => {
        const rimX = stock.width - old.width;
        const rimY = Math.floor((stock.height - old.height) / 2);
        const compass = load(source, resize.get(167)?.id);
        return withStockAlpha(stock, (x, y) => spritePixel(old, x - rimX, y - rimY) ||
            (compass ? spritePixel(compass, x, y) : 0));
    });

    const filters = interfaceSprites(interfaces, 751);
    const chat = interfaceSprites(interfaces, 752);
    put("chatbox/background", chat.get(1)?.id);
    put("chatbox/buttons_background_stones", fixed.get(61)?.id);
    // In this cache the filter and report sprites are contiguous state sets.
    // Check both base components before translating their state offsets.
    const filter = filters.get(29), report = filters.get(15);
    if (filter?.width === 56 && filter.height === 22 && filter.bytes.includes(Buffer.from("Public\0"), 29) &&
        report?.width === 111 && report.height === 22) {
        for (const [offset, state] of ["button", "button_hovered", "button_new_messages", "button_selected", "button_selected_hovered"].entries())
            put(`chatbox/${state}`, filter.id + offset);
        put("chatbox/report_button", report.id);
        put("chatbox/report_button_hovered", report.id + 1);
    }
    return sprites;
}

function uniqueNames(index: CacheIndex): Map<number, number> {
    const ids = new Map<number, number>(), duplicates = new Set<number>();
    for (const id of index.getArchiveIds()) {
        const name = index.getArchiveReference(id)?.nameHash;
        if (name === undefined || name === 0 || name === -1) continue;
        if (ids.has(name)) duplicates.add(name);
        else ids.set(name, id);
    }
    for (const id of duplicates) ids.delete(id);
    return ids;
}

export function readHistoricalUiTheme(id: "2009" | "2010", source: CacheIndex, interfaces: CacheIndex,
    target: CacheIndex, mapping: ReadonlyMap<string, string>): HdpsUiThemeData {
    const gameframe = id === "2010" ? historicalGameframe(source, interfaces, target, mapping) : new Map<number, HdpsUiSprite>();
    const sprites = [...gameframe.values()];
    const sourceNames = uniqueNames(source), targetNames = uniqueNames(target);
    const tabs = historicalTabSprites(interfaces, mapping);
    const ids = new Set([...mapping.values()].map(Number).filter(value => Number.isInteger(value) && value >= 0));
    for (const targetId of ids) {
        if (gameframe.has(targetId)) continue;
        const name = target.getArchiveReference(targetId)?.nameHash;
        const sourceId = tabs.get(targetId) ?? (name !== undefined && targetNames.get(name) === targetId ? sourceNames.get(name) : undefined);
        if (sourceId === undefined) continue;
        try {
            const raw = spriteFile(source, sourceId);
            const original = spriteFile(target, targetId);
            if (!raw || !original || raw.equals(original)) continue;
            const historical = singlePaletteSprite(source, sourceId, raw);
            const baseline = singlePaletteSprite(target, targetId, original);
            if (!historical || !baseline || (!tabs.has(targetId) && (Math.abs(historical.width - baseline.width) > 4 ||
                Math.abs(historical.height - baseline.height) > 4))) continue;
            const { width, height } = baseline;
            const png = encodeSprite(historical, width, height);
            if (png) sprites.push({ id: targetId, width, height, data: png.toString("base64") });
        } catch { /* A missing historical sprite uses the modern equivalent. */ }
    }
    return { id, name: id, sprites: sprites.sort((a, b) => a.id - b.id), widgets: [] };
}
