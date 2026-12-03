import type { GeometryPluginHooks } from "../../GeometryPluginHooks";
import type { CacheInfo } from "../../../../rs/cache/CacheInfo";
import { UnderlayFloorType } from "../../../../rs/config/floortype/UnderlayFloorType";
import { OverlayFloorType } from "../../../../rs/config/floortype/OverlayFloorType";
import type { TypeLoader } from "../../../../rs/config/TypeLoader";
import type { FloorType } from "../../../../rs/config/floortype/FloorType";
import type { TerrainAppearanceProvider, TerrainPaint } from "../../../../rs/scene/TerrainAppearance";
import { decodeHdosFloorDefinition } from "./HdosFloorFormat";
import { resolveHdosTerrainAppearance, resolveHdosTitleTopology, resolveHdosWorldTopology,
    type HdosTerrainLayer, type HdosTileTopology } from "./HdosTerrainAppearance";
import { addHdosTerrainBlends } from "./HdosTerrainBlends";

const FLOOR_FORMAT: CacheInfo = { name: "Native floor format", game: "oldschool", revision: 225,
    environment: "local", timestamp: "", size: 0 };

/** Read the merged cache's paint using the installed texture aliases. */
export const createHdpsTerrainAppearance: NonNullable<GeometryPluginHooks["createTerrainAppearance"]> = (bundle, caches, factory) => {
    const paintEnabled = (bundle as typeof bundle & { regionalTerrain?: boolean }).regionalTerrain;
    const titleTopologyEnabled = bundle.objects?.some(row => row.titlePlacement);
    if (!paintEnabled && !titleTopologyEnabled) return;
    const textures = new Map<number, number>();
    for (const row of bundle.textures) {
        const { pixels } = row;
        if (typeof pixels === "object" && pixels.cache === "hdps" && pixels.index === 30 && pixels.file === 7) {
            textures.set(pixels.archive - 1, row.id);
        }
    }

    function resolveFloor<Native extends UnderlayFloorType | OverlayFloorType, Base extends FloorType>(
        base: TypeLoader<Base>, group: number, makeFloor: (id: number) => Native,
    ) {
        const native = new Map<number, Native | undefined>();
        return (layer: HdosTerrainLayer | undefined): Native | Base | undefined => {
            if (!layer) return undefined;
            const { id } = layer;
            if (!layer.native) return id < base.getCount() ? base.load(id) : undefined;
            if (!native.has(id)) {
                let floor: Native | undefined;
                try {
                    floor = makeFloor(id);
                    decodeHdosFloorDefinition(floor, caches.readFile({ cache: "hdps", index: 2, archive: group, file: id }));
                    if (floor.textureId >= 0) {
                        const texture = textures.get(floor.textureId);
                        if (texture === undefined) {
                            native.set(id, undefined);
                            return undefined;
                        }
                        floor.textureId = texture;
                        floor.visualTexture = { id: texture, size: floor.textureSize };
                    }
                    floor.post();
                } catch {
                    floor = undefined;
                }
                native.set(id, floor);
            }
            return native.get(id);
        };
    }

    const underlayAt = resolveFloor(factory.getUnderlayTypeLoader(), 1, id => new UnderlayFloorType(id, FLOOR_FORMAT));
    const overlayAt = resolveFloor(factory.getOverlayTypeLoader(), 4, id => new OverlayFloorType(id, FLOOR_FORMAT));
    const memo = new WeakMap<Int8Array, { x: number; z: number; wide: boolean; paint?: ReadonlyMap<number, TerrainPaint> }>();
    const provider: TerrainAppearanceProvider = (x, z, bytes, wide) => {
        if (!paintEnabled) return;
        const saved = memo.get(bytes);
        if (saved?.x === x && saved.z === z && saved.wide === wide) return saved.paint;
        const result = new Map<number, TerrainPaint>();
        try {
            const archive = caches.readNamedFile("hdps", 5, `mm${x}_${z}`, 0);
            if (archive) {
                for (const [tile, row] of resolveHdosTerrainAppearance(archive, bytes, wide)) {
                    const underlay = underlayAt(row.underlay);
                    const overlay = overlayAt(row.overlay);
                    if ((row.underlay && !underlay) || (row.overlay && !overlay)) continue;
                    result.set(tile, { underlay, overlay, shape: row.shape, rotation: row.rotation });
                }
            }
        } catch {
            // A missing or unsupported merged map leaves the base terrain in use.
        }
        const paint = result.size ? result : undefined;
        memo.set(bytes, { x, z, wide, paint });
        return paint;
    };
    const topologyProvider = (decode: typeof resolveHdosTitleTopology): TerrainAppearanceProvider["titleTopology"] => {
        const topologyMemo = new WeakMap<Int8Array, { x: number; z: number; wide: boolean; topology?: ReadonlyMap<number, HdosTileTopology> }>();
        return (x, z, bytes, wide) => {
            const saved = topologyMemo.get(bytes);
            if (saved?.x === x && saved.z === z && saved.wide === wide) return saved.topology;
            let topology: ReadonlyMap<number, HdosTileTopology> | undefined;
            try {
                const archive = caches.readNamedFile("hdps", 5, `mm${x}_${z}`, 0);
                if (archive) {
                    const rows = decode(archive, bytes, wide);
                    if (rows.size) topology = rows;
                }
            } catch {
                // Missing or malformed archives leave the original topology in use.
            }
            topologyMemo.set(bytes, { x, z, wide, topology });
            return topology;
        };
    };
    if (titleTopologyEnabled) provider.titleTopology = topologyProvider(resolveHdosTitleTopology);
    if (titleTopologyEnabled && paintEnabled) provider.worldTopology = topologyProvider(resolveHdosWorldTopology);
    if (paintEnabled) provider.addSurfaceBlends = addHdosTerrainBlends;
    return provider;
};
