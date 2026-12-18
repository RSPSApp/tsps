import { isVisualSequenceId, type VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";

export type HdpsLoginNpcPoseRow = readonly [typeId: number, idle: number, walk: number];
export type HdpsLoginNpcPoses = ReadonlyMap<number, readonly [idle: number, walk: number]>;

export interface HdpsLoginNpcAssets {
    titleNpcPoses?: HdpsLoginNpcPoseRow[];
}

/** Title poses apply only to the selected native model and animation assets. */
export function selectHdpsLoginNpcPoses(rows: HdpsLoginNpcPoseRow[] | undefined, assets: VisualAssetBundle): HdpsLoginNpcPoses | undefined {
    if (!Array.isArray(rows) || !rows.length || !assets.npcs?.length || !assets.sequences.length) return;
    const nativeNpcs = new Set(assets.npcs.map(row => row.id));
    const imported = new Set(assets.sequences.map(row => row.id));
    const poses = new Map<number, readonly [number, number]>();
    const validSequence = (id: number) => isVisualSequenceId(id) && imported.has(id) ? id : -1;
    for (const row of rows) {
        if (!Array.isArray(row) || !nativeNpcs.has(row[0])) continue;
        const [id, idle, walk] = row;
        const pair = [validSequence(idle), validSequence(walk)] as const;
        if (pair[0] >= 0 || pair[1] >= 0) poses.set(id, pair);
    }
    return poses;
}
