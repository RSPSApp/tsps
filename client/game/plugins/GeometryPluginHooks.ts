import type { VisualAssetBundle } from "../../common/cache/VisualAssetBundle";
import type { Scene } from "../../rs/scene/Scene";
import type { SceneFragment } from "../../render/buffer/SceneBuffer";
import type { CacheLoaderFactory } from "../../rs/cache/loader/CacheLoaderFactory";
import type { openPluginCaches } from "../../rs/cache/PluginCacheMount";
import type { TerrainAppearanceProvider } from "../../rs/scene/TerrainAppearance";
import type { SceneryAppearanceProvider, SceneryDecorationProvider, TitleSceneryProvider } from "../../rs/scene/SceneBuilder";
import type { TerrainShadowMask } from "../../render/loader/TerrainShadowMask";

type UnderwaterBuilder = (bundle: VisualAssetBundle, scene: Scene, mapX: number, mapZ: number, border: number,
    factory: CacheLoaderFactory, textures: Map<number, number>) => {
        bed: SceneFragment; background: SceneFragment; columns: Float32Array; columnSize: number;
    } | undefined;
type TerrainFactory = (bundle: VisualAssetBundle, caches: NonNullable<ReturnType<typeof openPluginCaches>>,
    factory: CacheLoaderFactory) => TerrainAppearanceProvider | undefined;
export type { SceneryAppearance, SceneryDecorationProvider, TitleSceneryProvider } from "../../rs/scene/SceneBuilder";
type TitleSceneryFactory = (...args: Parameters<TerrainFactory>) => TitleSceneryProvider | undefined;
type SceneryDecorationFactory = (...args: Parameters<TerrainFactory>) => SceneryDecorationProvider | undefined;
type SceneryAppearanceFactory = (...args: Parameters<TerrainFactory>) => SceneryAppearanceProvider | undefined;
type TerrainShadowBuilder = (bundle: VisualAssetBundle, scene: Scene, mapX: number, mapZ: number,
    border: number, coreSize: number, maxLevel: number) => TerrainShadowMask | undefined;

export interface GeometryPluginHooks {
    buildUnderwater?: UnderwaterBuilder;
    createTerrainAppearance?: TerrainFactory;
    createTitleScenery?: TitleSceneryFactory;
    createSceneryDecorations?: SceneryDecorationFactory;
    createSceneryAppearance?: SceneryAppearanceFactory;
    buildTerrainShadow?: TerrainShadowBuilder;
}
