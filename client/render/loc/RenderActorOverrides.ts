type Tile = readonly [x: number, y: number, plane: number];
type Offset = readonly [x: number, y: number, yaw?: number];

export type PlayerRenderOverride = {
    index: number;
    at: Tile;
    offset?: Offset;
};

export type NpcRenderOverride = PlayerRenderOverride & {
    typeId: number;
    /** Scenery the NPC replaces. The NPC is hidden while that scenery is still being drawn. */
    replacedLoc?: { id: number; shape: number };
};

type SceneryMap = {
    getRenderBaseWorldX(): number;
    getRenderBaseWorldY(): number;
    getLocIdsAtLocal(level: number, x: number, y: number): number[];
    getLocTypeRotsAtLocal(level: number, x: number, y: number): number[];
};

const NO_OFFSET: Offset = [0, 0];
let npcs = new Map<number, NpcRenderOverride>();
let players = new Map<number, PlayerRenderOverride>();

export function setRenderActorOverrides(
    npcRows: readonly NpcRenderOverride[],
    playerRows: readonly PlayerRenderOverride[],
): void {
    npcs = new Map(npcRows.map(row => [row.index, row]));
    players = new Map(playerRows.map(row => [row.index, row]));
}

export function clearRenderActorOverrides(): void {
    npcs.clear();
    players.clear();
}

function atAnchor({ at: [x, y, level] }: PlayerRenderOverride, worldX: number, worldY: number, plane: number): boolean {
    return x === (worldX >> 7) && y === (worldY >> 7) && level === plane;
}

function npcOverride(
    index: number, typeId: number, worldX: number, worldY: number, plane: number,
): NpcRenderOverride | undefined {
    const npc = npcs.get(index);
    if (npc?.typeId === typeId && atAnchor(npc, worldX, worldY, plane)) return npc;
}

export function getNpcRenderOffset(index: number, typeId: number, worldX: number, worldY: number, plane: number): Offset {
    return npcOverride(index, typeId, worldX, worldY, plane)?.offset ?? NO_OFFSET;
}

export function getPlayerRenderOffset(index: number | undefined, worldX: number, worldY: number, plane: number): Offset {
    const player = index === undefined ? undefined : players.get(index);
    return player && atAnchor(player, worldX, worldY, plane) ? player.offset ?? NO_OFFSET : NO_OFFSET;
}

export function isNpcWaitingForScenery(
    index: number, typeId: number, worldX: number, worldY: number, plane: number, map: SceneryMap,
): boolean {
    const npc = npcOverride(index, typeId, worldX, worldY, plane);
    if (!npc?.replacedLoc) return false;
    const [x, y, level] = npc.at;
    const localX = x - map.getRenderBaseWorldX();
    const localY = y - map.getRenderBaseWorldY();
    const ids = map.getLocIdsAtLocal(level, localX, localY);
    const shapes = map.getLocTypeRotsAtLocal(level, localX, localY);
    const { id, shape } = npc.replacedLoc;
    return ids.some((candidate, i) => candidate === id && (shapes[i] & 63) === shape);
}
