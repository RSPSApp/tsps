import type { IdkTypeLoader } from "../rs/config/idktype/IdkTypeLoader";
import type { ObjTypeLoader } from "../rs/config/objtype/ObjTypeLoader";
import { Gender, PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import {
    PLAYER_BODY_RECOLOR_FROM_1,
    PLAYER_BODY_RECOLOR_FROM_2,
    PLAYER_BODY_RECOLOR_TO_1,
    PLAYER_BODY_RECOLOR_TO_2,
} from "../rs/config/player/PlayerDesignColors";
import { Model } from "../rs/model/Model";
import { ModelData } from "../rs/model/ModelData";
import type { ModelLoader } from "../rs/model/ModelLoader";
import type { TextureLoader } from "../rs/texture/TextureLoader";
import { clanMotifRevision, clanMotifTextures } from "../common/social/ClanMotif";

// PlayerComposition palette values originate from signed Java shorts, while
// ModelData stores face colours as unsigned 16-bit HSL values.
const asUnsignedHsl = (color: number): number => color & 0xffff;

/**
 * Lightweight player chathead builder using IDK kits for head/jaw.
 * Caches by appearance hash to avoid rebuilding every dialog.
 */
export class PlayerChatheadFactory {
    private cache = new Map<string, Model>();
    private static readonly CACHE_VERSION = "chathead_v3";

    constructor(
        private readonly modelLoader: ModelLoader,
        private readonly textureLoader: TextureLoader,
        private readonly idkLoader: IdkTypeLoader,
        private readonly objTypeLoader?: ObjTypeLoader,
    ) {}

    get(appearance: PlayerAppearance | undefined): Model | undefined {
        if (!appearance) {
            console.log("[PlayerChatheadFactory] No appearance provided");
            return undefined;
        }
        const keyBase = appearance.getCacheKey?.() ?? JSON.stringify(appearance);
        const key = `${keyBase}|${PlayerChatheadFactory.CACHE_VERSION}|m${clanMotifRevision()}`;
        const cached = this.cache.get(key);
        if (cached) return cached;

        // Detect malformed appearance where kits is actually equipment (length > 7)
        // or plain missing kits.
        let kits = appearance.kits;
        let equip = appearance.equip;

        if (kits && kits.length > 7) {
            // Likely equipment data misplaced in kits slot (common in some debug sources)
            if (!equip || equip.length === 0 || (equip.length > 0 && equip[0] === -1)) {
                equip = kits;
            }
            // Fallback to default body kits for the gender
            const def =
                appearance.gender === Gender.FEMALE
                    ? PlayerAppearance.defaultFemale(this.idkLoader)
                    : PlayerAppearance.defaultMale(this.idkLoader);
            kits = def.kits;
        }

        // If head/jaw kits are missing, seed them from defaults so the chathead still renders
        // when equipment definitions lack dedicated chat models.
        if (!kits || kits.length < 2 || kits[0] === -1 || kits[1] === -1) {
            const def =
                appearance.gender === Gender.FEMALE
                    ? PlayerAppearance.defaultFemale(this.idkLoader)
                    : PlayerAppearance.defaultMale(this.idkLoader);
            const safe = kits ? kits.slice(0, 7) : new Array<number>(7).fill(-1);
            if (safe.length < 7) safe.length = 7;
            if (safe[0] === -1) safe[0] = def.kits[0];
            if (safe[1] === -1) safe[1] = def.kits[1];
            kits = safe;
        }

        const headKitId = kits?.[0] ?? -1; // head
        const jawKitId = kits?.[1] ?? -1; // jaw/beard (OSRS part 1)

        const idkCount = this.idkLoader.getCount();
        // Debug log trimmed to avoid spam; toggle if needed.

        const modelIds: number[] = [];

        // Helper to push models
        const parts: ModelData[] = [];

        const preloaded = new Set<number>();

        const pushModels = (ids: number[]) => {
            for (const mid of ids) {
                if (typeof mid === "number" && mid >= 0) {
                    modelIds.push(mid | 0);
                }
            }
        };

        const pushItemModelDatas = (ids: number[], item: any) => {
            for (const mid of ids) {
                if (!(typeof mid === "number" && mid >= 0)) continue;
                const md = this.modelLoader.getModel(mid);
                if (!md) continue;
                if (item?.recolorFrom) {
                    for (let r = 0; r < item.recolorFrom.length; r++) {
                        md.recolor(item.recolorFrom[r], item.recolorTo?.[r]);
                    }
                }
                if (item?.retextureFrom) {
                    const motif = clanMotifTextures(item.id ?? item._id ?? -1);
                    for (let r = 0; r < item.retextureFrom.length; r++) {
                        md.retexture(item.retextureFrom[r], motif?.[r] ?? item.retextureTo?.[r]);
                    }
                }
                parts.push(md);
                preloaded.add(mid | 0);
                modelIds.push(mid | 0);
            }
        };

        const pushKitModels = (kitId: number) => {
            if (!(kitId >= 0)) return;
            const kit = this.idkLoader.load(kitId);
            if (!kit) return;

            // An empty chat-head list is intentional (e.g. a clean-shaven jaw).
            // Wearable body models use different coordinates and create floating fragments.
            if (Array.isArray(kit.ifModelIds)) {
                pushModels(kit.ifModelIds);
            }
        };

        // 1. Equipment (Helmets/Masks)
        let headCoveredByItem = false;
        let jawCoveredByItem = false;
        if (equip && equip.length > 0) {
            const rawHead = equip[0];
            if (rawHead >= 256 && rawHead < 512) {
                // 256-511 encodes a kit (id = val - 256)
                const kitId = rawHead - 256;
                console.log("[PlayerChatheadFactory] Head slot encoded as kit", { rawHead, kitId });
                pushKitModels(kitId);
                headCoveredByItem = true;
            } else if (rawHead >= 0 && this.objTypeLoader) {
                // Native appearances already contain decoded item IDs; legacy encodings
                // are fallback candidates, not replacements for the actual item.
                const candidates: number[] = [rawHead];
                const masked = rawHead & 0x7fff;
                const offsets = [0, -512, -1024, -2048, 512, 1024, 2048];
                for (const off of offsets) {
                    const cand = masked + off;
                    if (cand >= 0 && !candidates.includes(cand)) candidates.push(cand);
                }

                const objCount = (this.objTypeLoader as any)?.getCount?.();
                const headPreferred: { item: any; id: number }[] = [];
                const anyValid: { item: any; id: number }[] = [];

                const isValidItem = (it: any): boolean => {
                    if (!it) return false;
                    return typeof it.name === "string" && it.name !== "null";
                };

                for (const cand of candidates) {
                    try {
                        if (typeof objCount === "number" && cand >= objCount) {
                            console.warn("[PlayerChatheadFactory] candidate beyond obj count", {
                                cand,
                                objCount,
                            });
                            continue;
                        }
                        const it = this.objTypeLoader.load(cand);
                        const headPresent =
                            (it?.maleHeadModel ?? -1) >= 0 ||
                            (it?.maleHeadModel2 ?? -1) >= 0 ||
                            (it?.femaleHeadModel ?? -1) >= 0 ||
                            (it?.femaleHeadModel2 ?? -1) >= 0;
                        const info = {
                            name: (it as any)?.name,
                            m1: (it as any)?.maleHeadModel,
                            m2: (it as any)?.maleHeadModel2,
                            f1: (it as any)?.femaleHeadModel,
                            f2: (it as any)?.femaleHeadModel2,
                            b1: (it as any)?.maleModel,
                            b2: (it as any)?.maleModel1,
                            b3: (it as any)?.maleModel2,
                        };
                        if (isValidItem(it)) {
                            if (headPresent) headPreferred.push({ item: it, id: cand });
                            anyValid.push({ item: it, id: cand });
                        }
                    } catch (e) {
                        console.warn("[PlayerChatheadFactory] candidate load failed", { cand, e });
                    }
                }

                let foundItem: any;
                let resolvedItemId = -1;
                if (headPreferred.length) {
                    foundItem = headPreferred[0].item;
                    resolvedItemId = headPreferred[0].id;
                } else if (anyValid.length) {
                    foundItem = anyValid[0].item;
                    resolvedItemId = anyValid[0].id;
                }

                if (foundItem) {
                    // Unnote / unplaceholder to get real wearable definition
                    try {
                        if (foundItem.noteTemplate !== -1 && foundItem.unnotedId >= 0) {
                            const base = this.objTypeLoader.load(foundItem.unnotedId);
                            if (base) {
                                console.log("[PlayerChatheadFactory] Unnoting head item", {
                                    resolvedItemId,
                                    unnotedId: foundItem.unnotedId,
                                });
                                if (isValidItem(base)) {
                                    foundItem = base;
                                    resolvedItemId =
                                        foundItem.id ?? foundItem._id ?? resolvedItemId;
                                }
                            }
                        }
                        if (foundItem.placeholderTemplate !== -1 && foundItem.placeholder !== -1) {
                            const base = this.objTypeLoader.load(foundItem.placeholder);
                            if (base) {
                                console.log("[PlayerChatheadFactory] Unplaceholder head item", {
                                    resolvedItemId,
                                    placeholderId: foundItem.placeholder,
                                });
                                if (isValidItem(base)) {
                                    foundItem = base;
                                    resolvedItemId =
                                        foundItem.id ?? foundItem._id ?? resolvedItemId;
                                }
                            }
                        }
                    } catch {}

                    console.log("[PlayerChatheadFactory] Using head item", {
                        rawHeadItemId: rawHead,
                        resolvedItemId,
                        candidates,
                        name: (foundItem as any).name,
                        m1: foundItem.maleHeadModel,
                        m2: foundItem.maleHeadModel2,
                        f1: foundItem.femaleHeadModel,
                        f2: foundItem.femaleHeadModel2,
                    });
                    const isFemale = appearance.gender === Gender.FEMALE;
                    const primary = isFemale ? foundItem.femaleHeadModel : foundItem.maleHeadModel;
                    const secondary = isFemale
                        ? foundItem.femaleHeadModel2
                        : foundItem.maleHeadModel2;
                    const models: number[] = [];
                    if (primary >= 0) models.push(primary);
                    if (secondary >= 0) models.push(secondary);
                    if (models.length) {
                        pushItemModelDatas(models, foundItem);
                        const coveredSlots = [foundItem.wearPos2, foundItem.wearPos3];
                        headCoveredByItem = coveredSlots.includes(8);
                        jawCoveredByItem = coveredSlots.includes(11);
                    } else {
                        // Fallback: some items only populate body models; use them so helmets still show.
                        const bodyModels: number[] = [];
                        const b1 = isFemale ? foundItem.femaleModel : foundItem.maleModel;
                        const b2 = isFemale ? foundItem.femaleModel1 : foundItem.maleModel1;
                        const b3 = isFemale ? foundItem.femaleModel2 : foundItem.maleModel2;
                        if (b1 >= 0) bodyModels.push(b1);
                        if (b2 >= 0) bodyModels.push(b2);
                        if (b3 >= 0) bodyModels.push(b3);
                        if (bodyModels.length) {
                            console.log(
                                "[PlayerChatheadFactory] Using wearable body models as head fallback",
                                bodyModels,
                            );
                            pushItemModelDatas(bodyModels, foundItem);
                            headCoveredByItem = true;
                        }
                    }
                } else {
                    const objCount = (this.objTypeLoader as any)?.getCount?.();
                    console.warn("[PlayerChatheadFactory] Head item not found in candidates", {
                        rawHeadItemId: rawHead,
                        candidates,
                        objCount,
                    });
                    for (const cand of candidates) {
                        const md = this.modelLoader.getModel(cand);
                        if (md) {
                            console.log(
                                "[PlayerChatheadFactory] Treating candidate as direct model id",
                                cand,
                            );
                            parts.push(md);
                            modelIds.push(cand | 0);
                            headCoveredByItem = true;
                            break;
                        }
                    }
                }
            }
        }

        // 2. Kits (Hair/Jaw)
        // If head kit is missing, try to find a fallback from IDK
        let effectiveHeadKitId = headKitId;
        if (effectiveHeadKitId === -1) {
            console.warn("[PlayerChatheadFactory] Head kit missing. Scanning IDKs...");
            for (let id = 0; id < idkCount; id++) {
                try {
                    const kit = this.idkLoader.load(id);
                    if (!kit) continue;
                    const part = kit.bodyPartyId;
                    // Check for Head (0) and ensure it matches gender if possible
                    // (Simple heuristic: usually first heads are male, later female, but we check valid models)
                    if (part === 0) {
                        // Just pick the first available head for now as fallback
                        console.log("[PlayerChatheadFactory] Found fallback head kit", id);
                        effectiveHeadKitId = id;
                        break;
                    }
                } catch (e) {
                    console.warn("Error checking kit", id, e);
                }
            }
        }

        // Preserve head and jaw kits unless the equipped item explicitly covers them.
        if (!headCoveredByItem) pushKitModels(effectiveHeadKitId);
        if (!jawCoveredByItem) pushKitModels(jawKitId);

        if (modelIds.length === 0) {
            console.warn(
                "[PlayerChatheadFactory] No head/jaw models collected from kits or item. Returning.",
            );
        }

        console.log("[PlayerChatheadFactory] Final model IDs:", modelIds);

        if (!modelIds.length) {
            console.warn("[PlayerChatheadFactory] No model IDs found for chathead");
            return undefined;
        }

        const missesBefore = this.modelLoader.missCount ?? 0;
        for (const mid of modelIds) {
            const md = this.modelLoader.getModel(mid);
            if (md) {
                if (!preloaded.has(mid | 0)) parts.push(md);
            } else console.warn("[PlayerChatheadFactory] Failed to load model data", mid);
        }
        if (!parts.length) {
            console.warn("[PlayerChatheadFactory] No valid model parts loaded");
            return undefined;
        }
        if ((this.modelLoader.missCount ?? 0) !== missesBefore) {
            // A part is still streaming in; don't cache a partial chathead.
            return undefined;
        }

        const merged = ModelData.merge(parts, parts.length);

        // Match the PlayerComposition palette applied to in-world player models.
        // The chathead contains the head/jaw kits, so this covers hair and skin while
        // remaining correct for any additional recolorable chathead geometry.
        const colors = Array.isArray(appearance.colors) ? appearance.colors : [];
        for (let colorIndex = 0; colorIndex < 5; colorIndex++) {
            const paletteIndex = (colors[colorIndex] ?? 0) | 0;
            const primaryPalette = PLAYER_BODY_RECOLOR_TO_1[colorIndex] ?? [];
            if (paletteIndex >= 0 && paletteIndex < primaryPalette.length) {
                merged.recolor(
                    asUnsignedHsl(PLAYER_BODY_RECOLOR_FROM_1[colorIndex] | 0),
                    asUnsignedHsl(primaryPalette[paletteIndex] | 0),
                );
            }

            const secondaryPalette = PLAYER_BODY_RECOLOR_TO_2[colorIndex] ?? [];
            if (paletteIndex >= 0 && paletteIndex < secondaryPalette.length) {
                merged.recolor(
                    asUnsignedHsl(PLAYER_BODY_RECOLOR_FROM_2[colorIndex] | 0),
                    asUnsignedHsl(secondaryPalette[paletteIndex] | 0),
                );
            }
        }

        let model = merged.light(this.textureLoader, 64 + 64, 850, -30, -50, -30);
        this.cache.set(key, model);
        return model;
    }

    clear(): void {
        this.cache.clear();
    }
}
