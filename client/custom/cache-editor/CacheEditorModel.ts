/**
 * Pure helpers for the cache editor page, kept out of the component so they can be tested without a
 * renderer. Everything here is a path or a plain object: the page does the fetching and drawing.
 */

export type CacheKind = {
    kind: string;
    label: string;
    archive: string;
    decoded: boolean;
    /** A decoder or a name map exists, so the browser can open it. */
    usable?: boolean;
    /** A picker may offer this kind: there is a gameval name map to filter by. */
    searchable?: boolean;
    count?: number;
    named?: number;
};

export type CacheField = { name: string; type: string; ref?: string; many?: boolean; note?: string };

export type AssetKind = "model" | "sprite" | "texture" | "animation" | "graphic";

export type AssetRow = {
    kind: AssetKind; id: number; name: string; file: string; hash: string; size: number;
    /** An animation's frame count and the skeletons (frame maps) it moves. */
    frames?: number; framemaps?: number[];
    width?: number; height?: number;
    /** A graphic's model asset and its animation (a custom or a cache sequence). */
    model?: number | null; animation?: number | null;
};

/** What can be uploaded: a model or PNG sprite file, or an animation's or a graphic's folder (the add-ons' exports). */
export const UPLOAD_KINDS: readonly AssetKind[] = ["model", "sprite", "animation", "graphic"];
export const isFolderKind = (kind: AssetKind) => kind === "animation" || kind === "graphic";
/** The definition kind an animation or graphic asset is inspected as. */
export const definitionKindOf = (kind: AssetKind): string | null => kind === "animation" ? "seq" : kind === "graphic" ? "spotanim" : null;

/** One candidate of the asset library: an export under data/models, by its path there. */
export type LibraryEntry = { path: string; name: string; size?: number; files?: number; stored?: number | null; model?: boolean; animation?: boolean };

/**
 * Files picked with a folder input, as the authoring service takes them: `{ "seq.dat": base64 }`,
 * relative to the folder that was picked (a browser names them `player-anim/frames/1-2.dat`).
 */
export function folderUpload(files: ReadonlyArray<{ path: string; data: string }>): Record<string, string> {
    const split = files.map((file) => ({ parts: file.path.split(/[\\/]/).filter(Boolean), data: file.data }));
    const top = split.length && split.every((file) => file.parts.length > 1 && file.parts[0] === split[0].parts[0]) ? 1 : 0;
    return Object.fromEntries(split.map((file) => [file.parts.slice(top).join("/"), file.data]));
}

/** Definition kinds the Model Extractor can write files for. */
export const EXTRACT_KINDS = ["item", "npc", "loc", "seq", "spotanim"] as const;
export const canExtract = (kind: string) => (EXTRACT_KINDS as readonly string[]).includes(kind);

/** The Model Extractor's routes, on the loopback authoring service (they read and write local files). */
export const extractPath = (kind: string, id: number) => `/extract?${query({ kind, id })}`;
export const libraryPath = (kind: AssetKind) => `/library?${query({ kind })}`;
export const npcAnimationsPath = (id: number) => `/npc-animations?${query({ id })}`;
export const animationBodiesPath = (id: number) => `/animation-bodies?${query({ id })}`;

/** A data/models folder name the extractor accepts: lower case letters, digits and dashes. */
export const folderNameOf = (text: string) => text.toLowerCase().replace(/<[^>]*>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);

export type ExtractRow = { file: string; model: number | null; role: string; format: string };
export type ExtractDetails = {
    kind: string; id: number; name: string; symbol?: string | null; folder?: string;
    rows: ExtractRow[]; notes: string[]; recolours: Array<[number, number]>; retextures: Array<[number, number]>;
    unsupported?: string; custom?: { kind: AssetKind; id: number };
};

export type AnimationRow = { id: number; name: string; skeletal: boolean; roles?: string[]; sources?: string[]; fits?: boolean };
export type NpcAnimations = { id: number; skeleton: number | null; playerSkeleton: boolean; used: AnimationRow[]; related: AnimationRow[]; relatedTotal: number };
export type AnimationBody = { kind: "npc"; id: number; name: string; why: string };
export type AnimationBodies = { id: number; skeleton: number | null; playerSkeleton: boolean; bodies: AnimationBody[] };

export type AssetListing = {
    kind: AssetKind;
    index: number | null;
    total: number;
    offset: number;
    limit: number;
    /** Cache group ids in this index page. */
    cache: number[];
    /** Everything uploaded here, with the name a human gave it. */
    mine: AssetRow[];
};

export type CacheLink = {
    field: string;
    kind: string;
    id: number;
    name: string | null;
    exists: "known" | "missing" | "unverified";
    note?: string;
};

export type CacheDefinition = {
    kind: string;
    id: number;
    exists: boolean;
    name: string | null;
    label: string;
    values?: Record<string, unknown>;
    links?: CacheLink[];
    transforms?: {
        gatedBy: { kind: string; id: number; name: string | null } | null;
        children: Array<{ id: number; name: string | null; exists: string; fallback?: boolean }>;
        resolvedForPlayer?: number | null;
        note: string;
    };
    note?: string;
};

/** One overlay row, optionally based on a cache definition, plus the fields this project overrides. */
export type OverlayRow = { kind: string; id: number; baseId: number | null; fields: Record<string, unknown> };

const query = (entries: Record<string, string | number | undefined>) => {
    const parts = new URLSearchParams();
    for (const [key, value] of Object.entries(entries)) {
        if (value !== undefined && value !== "") parts.set(key, String(value));
    }
    return parts.toString();
};

export const kindsPath = () => "/api/cache-kinds";
export const fieldsPath = (kind: string, all = false) => `/api/cache-fields?${query({ kind, all: all ? "1" : undefined })}`;
export const assetsPath = (kind: AssetKind, offset = 0, limit = 100, q = "") =>
    `/api/cache-assets?${query({ kind, offset, limit, q })}`;

/** `model 1000000` -> `model 1000000 (my_loc)`, so a reference reads as something recognisable. */
export function labelRef(kind: string, id: number, name: string | null | undefined): string {
    const label = name && name !== "null" ? name : null;
    return label ? `${kind} ${id} (${label})` : `${kind} ${id}`;
}

/** The uploaded asset behind a reference, when that id is one of ours. */
export function assetFor(mine: readonly AssetRow[], kind: string, id: number): AssetRow | undefined {
    return mine.find((asset) => asset.kind === kind && asset.id === id);
}

/** Kinds the browser may list: a decoder or a name map, never a bare archive with neither. */
export const usableKinds = (kinds: readonly CacheKind[]) => kinds.filter((entry) => entry.usable !== false);

/**
 * Reference fields a picker may offer, with the kinds that can be searched by name. A field pointing
 * at models or sprites stays inspectable but is not offered, because there is nothing to search.
 */
export function pickableFields(fields: readonly CacheField[], kinds: readonly CacheKind[]): CacheField[] {
    const searchable = new Set(kinds.filter((entry) => entry.searchable).map((entry) => entry.kind));
    return fields.filter((field) => field.ref !== undefined && searchable.has(field.ref));
}

/** Sets a picked id on a draft: appends for a list field, replaces otherwise. */
export function withPickedId(row: OverlayRow, field: CacheField, id: number): OverlayRow {
    if (!field.many) return withField(row, field.name, id);
    const current = row.fields[field.name];
    const list = Array.isArray(current) ? current as number[] : [];
    return withField(row, field.name, list.includes(id) ? list : [...list, id]);
}
export const searchPath = (text: string, kind?: string | null, limit = 20) => `/api/cache-search?${query({ text, kind: kind ?? undefined, limit })}`;

/** Item, loc and NPC cache definitions expose model recolor pairs. */
export const supportsModelRecolor = (kind: string) => kind === "item" || kind === "loc" || kind === "npc";

/** Render packed OSRS HSL (H:6 bits, S:3 bits, L:7 bits) as an approximate CSS color. */
export function packedHslToHex(color: number): string {
    const hue = ((color >>> 10) & 63) / 64;
    const saturation = ((color >>> 7) & 7) / 7;
    const lightness = (color & 127) / 127;
    const hueToRgb = (p: number, q: number, t: number) => {
        let value = t;
        if (value < 0) value += 1;
        if (value > 1) value -= 1;
        if (value < 1 / 6) return p + (q - p) * 6 * value;
        if (value < 1 / 2) return q;
        if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
        return p;
    };
    let red: number;
    let green: number;
    let blue: number;
    if (saturation === 0) red = green = blue = lightness;
    else {
        const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
        const p = 2 * lightness - q;
        red = hueToRgb(p, q, hue + 1 / 3);
        green = hueToRgb(p, q, hue);
        blue = hueToRgb(p, q, hue - 1 / 3);
    }
    return `#${[red, green, blue].map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Convert a browser color-picker value to the nearest packed OSRS HSL value. */
export function hexToPackedHsl(hex: string): number {
    const match = /^#?([\da-f]{6})$/i.exec(hex);
    if (!match) throw new Error("Expected a six-digit hex color");
    const value = Number.parseInt(match[1], 16);
    const red = ((value >> 16) & 255) / 255;
    const green = ((value >> 8) & 255) / 255;
    const blue = (value & 255) / 255;
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const lightness = (max + min) / 2;
    let hue = 0;
    let saturation = 0;
    if (max !== min) {
        const delta = max - min;
        saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
        if (max === red) hue = (green - blue) / delta + (green < blue ? 6 : 0);
        else if (max === green) hue = (blue - red) / delta + 2;
        else hue = (red - green) / delta + 4;
        hue /= 6;
    }
    const packedHue = Math.round(hue * 64) & 63;
    const packedSaturation = Math.min(7, Math.max(0, Math.round(saturation * 7)));
    const packedLightness = Math.min(127, Math.max(0, Math.round(lightness * 127)));
    return ((packedHue << 10) | (packedSaturation << 7) | packedLightness);
}
export const inspectPath = (kind: string, id: number) => `/api/cache-inspect?${query({ kind, id })}`;
export const usedByPath = (kind: string, id: number, limit = 50) => `/api/cache-used-by?${query({ kind, id, limit })}`;

/**
 * The authoring service listens one above the game's websocket port - the same offset the server
 * applies (`WEBSOCKET_PORT + 1101`). Deriving it from the content base keeps one source of truth.
 */
export function authoringBase(contentBase: string | undefined): string | undefined {
    if (!contentBase) return undefined;
    try {
        const url = new URL(contentBase);
        // Only a local http world can have a loopback authoring service next to it.
        if (url.protocol !== "http:") return undefined;
        const port = Number(url.port || 80);
        if (!Number.isInteger(port) || port <= 0) return undefined;
        return `${url.protocol}//${url.hostname}:${port + 1101}`;
    } catch {
        return undefined;
    }
}

/** A new overlay row from an inspected base definition: only the fields this project owns. */
export function draftRow(definition: CacheDefinition, baseId: number | null, id: number): OverlayRow {
    return {
        kind: definition.kind,
        id,
        baseId,
        fields: {},
    };
}

/** Sets one field on a draft, removing it when the value is cleared. */
export function withField(row: OverlayRow, field: string, value: unknown | undefined): OverlayRow {
    const fields = { ...row.fields };
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) delete fields[field];
    else fields[field] = value;
    return { ...row, fields };
}

/**
 * Problems the page can see before asking the server, so an obvious mistake never becomes a 400.
 * The authoritative checks (cache existence, transport budget) live in the server's document audit.
 */
export function draftProblems(row: OverlayRow, base: CacheDefinition | null, overlayIdStart: number): string[] {
    const problems: string[] = [];
    if (!Number.isInteger(row.id) || row.id < overlayIdStart) problems.push(`id must be ${overlayIdStart} or above (above the cache's own count)`);
    if (row.baseId !== null && (!Number.isInteger(row.baseId) || !base?.exists)) problems.push("base must be a definition that exists in the cache");
    if (Object.keys(row.fields).length === 0) problems.push("nothing is overridden yet");
    return problems;
}

/** Groups links by field, so a list field shows once with all of its targets. */
export function linksByField(links: readonly CacheLink[] | undefined): Array<{ field: string; entries: CacheLink[] }> {
    const out = new Map<string, CacheLink[]>();
    for (const link of links ?? []) out.set(link.field, [...(out.get(link.field) ?? []), link]);
    return [...out.entries()].map(([field, entries]) => ({ field, entries }));
}

export const linkTone = (link: CacheLink): "known" | "missing" | "unverified" => link.exists;

/** Keep structured cache fields lossless while editing; reject malformed input before saving. */
export function formatFieldValue(value: unknown): string {
    return value === undefined ? "" : typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
}
export function parseFieldValue(field: CacheField, raw: string): unknown {
    const text = raw.trim();
    const parse = (type: string, value: unknown): boolean => {
        if (type.endsWith("[]")) return Array.isArray(value) && value.every(entry => (entry === null && field.name === "actions") || parse(type.slice(0, -2), entry));
        if (type === "int") return typeof value === "number" && Number.isInteger(value);
        if (type === "number") return typeof value === "number" && Number.isFinite(value);
        if (type === "map") return value !== null && typeof value === "object" && !Array.isArray(value);
        return typeof value === type;
    };
    let value: unknown = raw;
    if (field.type.endsWith("[]") || field.type === "map") {
        try { value = JSON.parse(text || (field.type === "map" ? "{}" : "[]")); }
        catch { throw new Error(`${field.name}: enter valid JSON (${field.type})`); }
    } else if (field.type === "int" || field.type === "number") value = text ? Number(text) : NaN;
    else if (field.type === "boolean") value = text === "true" ? true : text === "false" ? false : undefined;
    if (!parse(field.type, value)) throw new Error(`${field.name}: expected ${field.type}`);
    return value;
}
export function initialOverrides(fields: readonly CacheField[], name: string): Record<string, unknown> {
    return name && fields.some(field => field.name === "name") ? { name } : {};
}
