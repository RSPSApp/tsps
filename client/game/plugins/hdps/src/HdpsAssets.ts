import type { VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";
import { VISUAL_ITEM_MODEL_FIELDS } from "../../../../common/cache/VisualItem";

export function selectHdpsAssets(bundle: VisualAssetBundle,
    options: { models?: boolean; npcModels?: boolean; playerModels?: boolean; worldModels?: boolean; itemIcons?: boolean;
        textures: boolean; animations: boolean; terrain?: boolean; sky?: boolean }): VisualAssetBundle {
    const npcModels = options.npcModels ?? options.models ?? true;
    const playerModels = options.playerModels ?? options.models ?? true;
    const worldModels = options.worldModels ?? options.models ?? true;
    const itemIcons = options.itemIcons ?? options.models ?? true;
    const anyModels = npcModels || playerModels || worldModels || itemIcons;
    const terrain = worldModels && (options.terrain ?? true);
    const selected = { ...bundle,
        nativeActorLighting: true,
        regionalTerrain: terrain && options.textures,
        models: !anyModels ? [] : options.textures ? bundle.models : bundle.models.filter(row => !row.textureIds?.length),
        textures: (anyModels || terrain) && options.textures ? bundle.textures : [],
        underlays: terrain && options.textures ? bundle.underlays : [],
        overlays: terrain && options.textures ? bundle.overlays : [],
        sequences: options.animations ? bundle.sequences : [],
        frames: options.animations ? bundle.frames : [],
        frameSources: options.animations ? bundle.frameSources : [],
        bases: options.animations ? bundle.bases : [],
        water: worldModels && options.textures ? bundle.water : undefined,
        underwater: terrain && options.textures ? bundle.underwater : undefined,
        itemContexts: { inventory: itemIcons, wearables: playerModels },
        sky: options.sky === false ? undefined : bundle.sky,
    };
    const models = new Set(selected.models.map(row => row.id));
    selected.modelAliases = (bundle.modelAliases ?? []).filter(([, backing]) => models.has(backing));
    const aliases = new Map(selected.modelAliases);
    const hasModel = (id: number) => models.has(aliases.get(id) ?? id);
    selected.worldModelAliases = worldModels ? bundle.worldModelAliases?.filter(([, visual]) => hasModel(visual)) : undefined;
    selected.npcModelAliases = npcModels ? bundle.npcModelAliases?.filter(([, visual]) => hasModel(visual)) : undefined;
    const worldModelAliasExclusions: number[] = [];
    selected.objects = !worldModels ? [] : (bundle.objects ?? []).filter(row => {
        const available = (options.animations || row.visualSequenceId === undefined) &&
            row.models.flat().every(hasModel) && (options.textures || !row.retextureTo.length);
        if (!available && selected.worldModelAliases?.length) worldModelAliasExclusions.push(row.id);
        return available;
    });
    selected.worldModelAliasExclusions = worldModelAliasExclusions.length ? worldModelAliasExclusions : undefined;
    selected.kits = !playerModels ? [] : (bundle.kits ?? []).filter(row =>
        [...row.modelIds, ...row.ifModelIds].every(id => id === -1 || models.has(aliases.get(id) ?? id)) && (options.textures || !row.retextureTo.length));
    const npcModelAliasExclusions: number[] = [];
    selected.npcs = !npcModels ? [] : (bundle.npcs ?? []).filter(row => {
        const available = (options.animations || (row.visualIdleSequenceId === undefined && row.visualWalkSequenceId === undefined)) &&
            [...row.modelIds, ...row.chatheadModelIds].every(hasModel) && (options.textures || !row.retextureTo.length);
        if (!available && selected.npcModelAliases?.length) npcModelAliasExclusions.push(row.id);
        return available;
    });
    selected.npcModelAliasExclusions = npcModelAliasExclusions.length ? npcModelAliasExclusions : undefined;
    selected.items = !playerModels && !itemIcons ? [] : (bundle.items ?? []).filter(row =>
        VISUAL_ITEM_MODEL_FIELDS.every(field => row[field] === -1 || models.has(aliases.get(row[field]) ?? row[field])) && (options.textures || !row.retextureTo.length));
    const active = selected.models.length > 0 || selected.textures.length > 0 || selected.sequences.length > 0 ||
        !!selected.underlays?.length || !!selected.overlays?.length || !!selected.objects?.length || !!selected.kits?.length || !!selected.npcs?.length || !!selected.items?.length;
    // Unhashed legacy packs bypass persistent geometry caching in the worker. A source-cache
    // digest alone cannot identify changes to the importer or normalized animation records.
    selected.contentHash = !active ? "" : bundle.contentHash
        ? `${bundle.contentHash}:npc${+npcModels}-players${+playerModels}-world${+worldModels}-items${+itemIcons}-textures${+options.textures}-animations${+options.animations}-terrain${+terrain}-actor-lighting1`
        : undefined;
    return selected;
}
