import type { VisualObject } from "./VisualObject";
import type { VisualKit } from "./VisualKit";
import type { VisualEnvironment } from "./VisualEnvironment";
import type { VisualWater } from "./VisualWater";
import type { VisualNpc } from "./VisualNpc";
import type { VisualItem } from "./VisualItem";
import type { VisualSkyAssets } from "./VisualSky";
import type { VisualUnderwater } from "./VisualUnderwater";
import type { VisualBytes, VisualFileReference } from "./VisualFile";
import type { CacheInfo } from "../../rs/cache/CacheInfo";

/** Local, portable visual replacements. Gameplay definitions remain in the server's cache. */
export interface VisualAssetBundle {
    format: 1;
    target: { game: "oldschool"; revision: number; cacheName: string };
    source: { name: string; sha256: string };
    /** SHA256 of the normalized imported bundle; selected runtime variants append their choices. */
    contentHash?: string;
    /** The active visual renderer lights stock and replaced actors using posed cache normals. */
    nativeActorLighting?: boolean;
    models: Array<{ id: number; data: VisualBytes; textureIds?: Array<[number, number]> }>;
    /** Separate native references can reuse one decoded source payload without duplicating it in the pack. */
    modelAliases?: Array<[number, number]>;
    /** Stock scenery model ids and their verified replacements, used by the loc loader. */
    worldModelAliases?: Array<[number, number]>;
    /** Authored scenery that reverts to stock when its appearance assets are disabled. */
    worldModelAliasExclusions?: number[];
    /** Stock NPC model ids with replacements that retain the original animation bindings. */
    npcModelAliases?: Array<[number, number]>;
    /** Authored NPCs that revert to stock when their appearance assets are disabled. */
    npcModelAliasExclusions?: number[];
    objects?: VisualObject[];
    kits?: VisualKit[];
    npcs?: VisualNpc[];
    items?: VisualItem[];
    /** Selected runtime contexts; absent in an imported pack means both contexts. */
    itemContexts?: { inventory: boolean; wearables: boolean };
    environments?: VisualEnvironment[];
    water?: VisualWater;
    sky?: VisualSkyAssets;
    underwater?: VisualUnderwater;
    sequences: VisualSequence[];
    frames: VisualFrame[];
    frameSources?: Array<{ id: number; baseId: number; data: VisualFileReference }>;
    frameSourceFormat?: CacheInfo;
    bases: VisualBase[];
    textures: VisualTexture[];
    underlays?: VisualFloor[];
    overlays?: VisualFloor[];
    /** Compatible UI PNGs from the user's local theme pack, keyed by verified cache sprite id. */
    sprites?: Array<{ id: number; data: string; width: number; height: number }>;
}

export interface VisualFloor {
    id: number;
    rgb: number;
    textureId: number;
    textureSize: number;
    secondaryRgb?: number;
    textureBrightness?: number;
    blendTexture?: boolean;
    hideUnderlay?: boolean;
    underwaterColor?: number;
    waterOpacity?: number;
}

/** Native frame IDs here are source-local; the runtime assigns a separate namespace. */
export interface VisualSequence {
    id: number;
    frameIds: number[];
    frameLengths: number[];
    frameStep: number;
    masks?: number[];
    chatFrameIds?: number[];
}

/** Presentation sequences can refer directly to a source animation without replacing a gameplay ID. */
export const VISUAL_SEQUENCE_NAMESPACE = 0x20000000;

export function visualSequenceId(nativeId: number): number {
    if (!Number.isInteger(nativeId) || nativeId < 0 || nativeId >= 65535) {
        throw new Error(`Invalid native sequence id ${nativeId}`);
    }
    return VISUAL_SEQUENCE_NAMESPACE + nativeId;
}

export function isVisualSequenceId(id: number): boolean {
    return Number.isInteger(id) && id >= VISUAL_SEQUENCE_NAMESPACE && id < VISUAL_SEQUENCE_NAMESPACE + 65535;
}

export interface VisualFrame {
    id: number;
    baseId: number;
    groups: number[];
    x: number[];
    y: number[];
    z: number[];
    reset: number[];
    alpha: boolean;
    color: boolean;
}

export interface VisualBase {
    id: number;
    types: number[];
    transformActor: boolean[];
    masks: number[];
    labels: number[][];
}

export interface VisualTexture {
    id: number;
    size: number;
    /** Little-endian ARGB32 pixels, base64 encoded. */
    pixels: VisualBytes;
    averageHsl: number;
    transparent: boolean;
    /** Whether the source's software item renderer uses the texture instead of face colours. */
    softwareTexture?: boolean;
    color?: { grayBlend: number; brightness: number; effect?: 0 | 1 | 2 | 4 | 5 | 6; effectArgument?: number; clampU?: boolean; clampV?: boolean };
    material: { animU: number; animV: number; alphaCutOff: number; frameCount: number; animSpeed: number };
}

/** Geometry workers do not draw skies, water volumes or UI. Avoid cloning those payloads per worker. */
export function visualGeometryAssets(bundle: VisualAssetBundle): VisualAssetBundle {
    const { sprites, water, sky, environments, ...geometry } = bundle;
    return geometry;
}
