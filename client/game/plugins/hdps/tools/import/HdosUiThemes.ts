import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import { SpriteLoader } from "../../../../../rs/sprite/SpriteLoader";
import type { HdpsUiSprite, HdpsUiThemeData, HdpsUiWidgetRule } from "../../src/HdpsUiThemeData";
import { uiSpriteMappings } from "./HdosFormats";
import { readHistoricalUiTheme, spriteInfo } from "./HdosUiCacheSprites";

type Value = number | number[] | boolean;
type Table = { name: string; values: Map<string, Value> };

function properties(text: string): Map<string, string> {
    const values = new Map<string, string>();
    for (const line of text.split(/\r?\n/)) {
        const match = /^\s*([\w./-]+)\s*=\s*(.*?)\s*$/.exec(line);
        if (match) values.set(match[1], match[2]);
    }
    return values;
}

function integer(value: string): number | undefined {
    if (!/^(?:-?\d+|0x[\da-f]+)$/i.test(value)) return undefined;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/** Reads the subset used by the shipped rules and theme color overrides. */
function tables(text: string): Table[] {
    const rows: Table[] = [];
    const ordinary = new Map<string, Table>();
    const get = (name: string): Table => {
        const previous = ordinary.get(name);
        if (previous) return previous;
        const table = { name, values: new Map<string, Value>() };
        rows.push(table);
        ordinary.set(name, table);
        return table;
    };
    let current = get("");
    for (const source of text.split(/\r?\n/)) {
        const line = source.split("#", 1)[0].trim();
        const array = /^\[\[([\w.-]+)\]\]$/.exec(line);
        if (array) {
            current = { name: array[1], values: new Map() };
            rows.push(current);
            continue;
        }
        const table = /^\[([\w.-]+)\]$/.exec(line);
        if (table) { current = get(table[1]); continue; }
        const property = /^([\w.-]+)\s*=\s*(.+)$/.exec(line);
        if (!property) continue;
        const [, key, raw] = property;
        const parts = key.split(".");
        const name = parts.pop()!;
        const values = parts.length ? get([current.name, ...parts].filter(Boolean).join(".")).values : current.values;
        if (raw === "true" || raw === "false") values.set(name, raw === "true");
        else if (raw.startsWith("[") && raw.endsWith("]")) {
            const list = raw.slice(1, -1).split(",").map(s => s.trim()).filter(Boolean).map(integer);
            if (list.every((value): value is number => value !== undefined)) values.set(name, list);
        } else {
            const value = integer(raw);
            if (value !== undefined) values.set(name, value);
        }
    }
    return rows;
}

const list = (value: Value | undefined): number[] | undefined => Array.isArray(value) ? value :
    typeof value === "number" ? [value] : undefined;
const number = (value: Value | undefined): number | undefined => typeof value === "number" ? value : undefined;

export function readHdosUiWidgetRules(base: string, theme: string): Pick<HdpsUiThemeData, "widgets" | "colors"> {
    const overrides = new Map(tables(theme).map(row => [row.name, row.values]));
    type Section = { name: string; rows: Table["values"][]; sections: Map<string, Section> };
    type RuleState = Partial<Omit<HdpsUiWidgetRule, "scripts" | "children">> & { script?: number; child?: number };
    const root: Section = { name: "", rows: [], sections: new Map() };
    for (const row of tables(base)) {
        if (!row.name) continue;
        let section = root;
        for (const part of row.name.split(".")) {
            let next = section.sections.get(part);
            if (!next) {
                next = { name: section.name ? `${section.name}.${part}` : part, rows: [], sections: new Map() };
                section.sections.set(part, next);
            }
            section = next;
        }
        section.rows.push(row.values);
    }
    const widgets = new Map<string, HdpsUiWidgetRule>();
    const empty = new Map<string, Value>();
    function visit(section: Section, parent: RuleState): void {
        const custom = overrides.get(section.name);
        for (const row of section.rows.length ? section.rows : [empty]) {
            const baseColor = number(row.get("color"));
            const opacity = number(row.get("opacity"));
            const fields: RuleState = {
                ...parent,
                group: number(row.get("interface")) ?? parent.group,
                baseColor: baseColor ?? parent.baseColor,
                color: baseColor === undefined ? parent.color : number(custom?.get("color")) ??
                    (parent.color === parent.baseColor ? baseColor : parent.color),
                opacity: opacity === undefined ? parent.opacity : number(custom?.get("opacity")) ?? opacity,
                type: number(row.get("type")) ?? parent.type,
                newType: number(row.get("newType")) ?? parent.newType,
                explicit: row.has("explicit") ? true : parent.explicit,
                activeWidget: row.has("activeWidget") ? true : parent.activeWidget,
            };
            const ids = list(row.get("varbit")), values = list(row.get("varbitValue"));
            if (ids && ids.length !== values?.length) continue;
            if (ids) fields.varbits = ids.map((id, i) => ({ id, value: values![i] }));
            const scripts = list(row.get("scripts")) ?? [fields.script];
            const children = list(row.get("children"));
            const dynamic = row.get("dynamicChildren");
            for (const script of scripts) {
                for (const child of children ?? []) visitBranch(section, row, { ...fields, script, child }, dynamic);
                // The native parser visits the inherited child after its declared children and clears this row's dynamic selector.
                visitBranch(section, row, { ...fields, script }, children ? undefined : dynamic);
            }
        }
    }
    function visitBranch(section: Section, row: Table["values"], fields: RuleState, dynamic: Value | undefined): void {
        for (const nested of section.sections.values()) visit(nested, fields);
        const { script, child, group, color, ...properties } = fields;
        if (row.has("skip") || script === undefined || child === undefined || group === undefined || color === undefined) return;
        const dynamicChildren = dynamic === true ? true : list(dynamic) ?? properties.dynamicChildren;
        const rule: HdpsUiWidgetRule = { ...properties, group, color, children: [child], scripts: [script], dynamicChildren };
        const key = JSON.stringify({ ...rule, scripts: undefined });
        const existing = widgets.get(key);
        if (!existing) widgets.set(key, rule);
        else if (!existing.scripts.includes(script)) existing.scripts.push(script);
    }
    for (const section of root.sections.values()) visit(section, {});
    const overlayDefaults = root.sections.get("overlay")?.rows[0];
    const overlay = number(overrides.get("overlay")?.get("color")) ?? number(overlayDefaults?.get("color"));
    const overlayBorder = number(overrides.get("overlay")?.get("border_color")) ?? number(overlayDefaults?.get("border_color"));
    return { widgets: [...widgets.values()], colors: overlay !== undefined || overlayBorder !== undefined ? { overlay, overlayBorder } : undefined };
}

interface ThemeSource {
    key: string;
    metadata: Map<string, string>;
    text(file: string): Promise<string | undefined>;
    image(file: string): Promise<Buffer | undefined>;
}

const validThemeName = (name: string): boolean => /^[\w -]+$/.test(name);
const validResource = (name: string): boolean => /^[\w/-]+$/.test(name) && !name.startsWith("/");
const themeId = (name: string): string => name.toLowerCase().replace(/\s+/g, "-");

async function zippedTheme(zip: JSZip, key: string): Promise<ThemeSource> {
    const text = (file: string) => Promise.resolve(zip.file(`${key}/${file}`)?.async("string"));
    return {
        key, metadata: properties(await text("pack.properties") ?? ""), text,
        image: async file => { const entry = zip.file(`${key}/${file}`); return entry ? Buffer.from(await entry.async("uint8array")) : undefined; },
    };
}

function localThemes(directory: string): ThemeSource[] {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory() && validThemeName(entry.name)).map(entry => {
        const root = path.join(directory, entry.name);
        const read = (file: string): Buffer | undefined => {
            const target = path.join(root, file);
            const stat = fs.statSync(target, { throwIfNoEntry: false });
            return stat?.isFile() && stat.size <= 4 * 1024 * 1024 ? fs.readFileSync(target) : undefined;
        };
        return {
            key: entry.name,
            metadata: properties(read("pack.properties")?.toString() ?? ""),
            text: async file => read(file)?.toString(),
            image: async file => read(file),
        };
    });
}

function legacyThemeOverrides(colors: string, backwardsMap: string): string {
    const legacy = properties(colors), result: string[] = [];
    for (const [name, key] of properties(backwardsMap)) {
        const color = legacy.get(key);
        if (color !== undefined && integer(color) !== undefined) result.push(`${name}.color=${color}`);
    }
    return result.join("\n");
}

export interface HistoricalUiCache {
    id: "2009" | "2010";
    sprites: CacheIndex;
    interfaces: CacheIndex;
}

export async function importHdosUiThemes(installation: string, targetSprites: CacheIndex, historical: HistoricalUiCache[] = []): Promise<{
    themes: HdpsUiThemeData[]; legacy: HdpsUiSprite[];
}> {
    const jar = await JSZip.loadAsync(fs.readFileSync(path.join(installation, "code/client-main.jar")));
    const rules = await jar.file("uithemes-overrides/overrides.toml")?.async("string");
    const mappings = await jar.file("uithemes-overrides/legacy-sprite-map.properties")?.async("string");
    if (!rules || !mappings) throw new Error("HDOS UI theme rules are absent");
    const backwards = await jar.file("uithemes-overrides/backwards-map.properties")?.async("string") ?? "";
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(installation, "bin/ui-themes.zip")));
    const keys = [...new Set(Object.keys(zip.files).map(name => name.split("/")[0]))].filter(validThemeName);
    const bundled = await Promise.all(keys.map(key => zippedTheme(zip, key)));
    const sources = [...bundled, ...localThemes(path.join(installation, "ui-themes"))];
    const sourceByKey = new Map(sources.map(source => [source.key, source]));
    const rows: HdpsUiThemeData[] = [];
    for (const source of sourceByKey.values()) {
        if (source.key.startsWith("_")) continue;
        const name = source.metadata.get("displayName") ?? source.key;
        const chain: ThemeSource[] = [];
        let layer: ThemeSource | undefined = source;
        const seen = new Set<string>();
        while (layer && !seen.has(layer.key)) {
            chain.unshift(layer);
            seen.add(layer.key);
            layer = sourceByKey.get(layer.metadata.get("inherits") ?? "");
        }
        const sprites = new Map<number, HdpsUiSprite>();
        const sourceMappings = properties(mappings);
        for (const entry of chain) {
            for (const [key, value] of properties(await entry.text("sprite-map.properties") ?? "")) sourceMappings.set(key, value);
            for (const [resource, value] of sourceMappings) {
                const id = integer(value);
                if (!validResource(resource) || id === undefined || id < 0 || !targetSprites.archiveExists(id)) continue;
                const image = await entry.image(`${resource}.png`);
                const size = image && spriteInfo(image);
                if (image && size) sprites.set(id, { id, data: image.toString("base64"), ...size });
            }
        }
        const theme = await source.text("overrides.toml");
        const overrides = theme ?? legacyThemeOverrides(await source.text("color.properties") ?? "", backwards);
        if (sprites.size || theme !== undefined || overrides) {
            rows.push({ id: themeId(source.key), name, sprites: [...sprites.values()].sort((a, b) => a.id - b.id),
                ...readHdosUiWidgetRules(rules, overrides) });
        }
    }
    const originalTheme = new Map(rows.find(theme => theme.id === "2008")?.sprites.map(sprite => [sprite.id, sprite]));
    const legacy = uiSpriteMappings(mappings).flatMap(({ id }) => {
        const sprite = originalTheme.get(id);
        if (!sprite) return [];
        try {
            const original = SpriteLoader.loadIntoIndexedSprite(targetSprites, id);
            return original?.width === sprite.width && original.height === sprite.height ? [sprite] : [];
        } catch { return []; }
    });
    const namedMappings = properties(mappings);
    for (const source of historical) {
        if (rows.some(theme => theme.id === source.id)) continue;
        const theme = readHistoricalUiTheme(source.id, source.sprites, source.interfaces, targetSprites, namedMappings);
        if (theme.sprites.length) rows.push(theme);
    }
    return { themes: rows, legacy };
}
