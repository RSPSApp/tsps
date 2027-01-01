import type { OsrsClient } from "../game/OsrsClient";
import type { ClientPlugin } from "../game/plugins/ClientPluginManager";
import type { SceneLoc } from "../game/scene/SceneGeometry";
import { MenuTargetType } from "../rs/MenuEntry";
import { packWorldMapCoord } from "../rs/map/WorldMapArea";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
import type { ReplayHighlight } from "./ReplayFile";
import { ClientState } from "../game/ClientState";

/** Quest Helper's. */
const COLOR = 0x00ffff;
const OUTLINE = { color: COLOR, alpha: 1, width: 2 };
/** One the cache's scripts leave alone. */
const TILE_SLOT = 77;
const TILE_FILL_PERCENT = 20;
const LEVELS = [0, 1, 2, 3];

const plain = (name: string | undefined) => {
    const text = name?.replace(/<[^>]*>/g, "").trim();
    return text && text !== "null" ? text : undefined;
};

export function npcName(client: OsrsClient, ecsId: number): string | undefined {
    const type = client.npcTypeLoader.load(client.npcEcs.getNpcTypeId(ecsId));
    return plain((type?.transforms ? type.transform(client.varManager, client.npcTypeLoader) ?? type : type)?.name);
}

function objectName(client: OsrsClient, id: number): string | undefined {
    const type = client.locTypeLoader.load(id);
    return plain((type?.transforms ? type.transform(client.varManager, client.locTypeLoader) ?? type : type)?.name);
}

/** In tiles, `z` being the map's y. */
export function npcPosition({ npcEcs }: OsrsClient, ecsId: number): { x: number; z: number } {
    const map = npcEcs.getMapId(ecsId);
    return { x: (map >> 8) * 64 + npcEcs.getX(ecsId) / 128, z: (map & 0xff) * 64 + npcEcs.getY(ecsId) / 128 };
}

export function highlightName(highlight: ReplayHighlight): string {
    if (highlight.kind === "tile") return `${highlight.x}, ${highlight.y}`;
    return highlight.kind === "object" ? highlight.name ?? `Object ${highlight.id}` : highlight.name;
}

export function highlightKey(highlight: ReplayHighlight): string {
    switch (highlight.kind) {
        case "npc": return `npc:${highlight.id ?? highlight.name}`;
        case "player": return `player:${highlight.name.toLowerCase()}`;
        case "object": return `object:${highlight.id}:${highlight.x}:${highlight.y}:${highlight.level ?? ""}`;
        case "interface": return `interface:${highlight.id}:${highlight.child ?? ""}:${highlight.child === undefined ? highlight.item ?? "" : ""}`;
        case "tile": return `tile:${highlight.x}:${highlight.y}:${highlight.level ?? ""}`;
    }
}

/** Outlines things in the world, with the client's own outlines and tile marks, and finds what the mouse points at. */
export class ReplayHighlights {
    private shown: readonly ReplayHighlight[] = [];

    constructor(private readonly client: OsrsClient) {}

    readonly hooks: Pick<ClientPlugin, "npcOutlines" | "locOutlines" | "playerOutlines"> = {
        npcOutlines: () => this.shown.flatMap((highlight) => {
            const ecsId = highlight.kind === "npc" && highlight.id !== undefined ? this.client.npcEcs.getEcsIdForServer(highlight.id) : undefined;
            return ecsId === undefined || ecsId < 0 ? [] : [{ ecsId, serverId: (highlight as { id: number }).id, ...OUTLINE }];
        }),
        locOutlines: () => this.shown.flatMap((highlight) => {
            const loc = highlight.kind === "object" ? this.objectAt(highlight.id, highlight.x, highlight.y, highlight.level) : undefined;
            return loc ? [{ loc, ...OUTLINE }] : [];
        }),
        playerOutlines: () => {
            const { playerEcs } = this.client;
            const names = new Set(this.shown.flatMap((highlight) => highlight.kind === "player" ? [highlight.name.toLowerCase()] : []));
            if (names.size === 0) return [];
            return [...playerEcs.getAllServerIds()].flatMap((serverId) => {
                const index = playerEcs.getIndexForServerId(serverId);
                return index !== undefined && names.has(plain(playerEcs.getName(index))?.toLowerCase() ?? "") ? [{ serverId, ...OUTLINE }] : [];
            });
        },
    };

    /** Shows these and nothing else. An NPC known by name only is the nearest to `near`. */
    show(highlights: readonly ReplayHighlight[], near?: { x?: number; y?: number }): void {
        this.shown = highlights.map((highlight) => highlight.kind === "npc" && highlight.id === undefined ? { ...highlight, id: this.nearest(highlight, near) } : highlight);
        const { tileHighlightManager: tiles } = this.client;
        tiles.clear(TILE_SLOT);
        tiles.configure(TILE_SLOT, COLOR, OUTLINE.width, TILE_FILL_PERCENT, 0);
        for (const highlight of this.shown) {
            if (highlight.kind === "tile") tiles.set(packWorldMapCoord({ x: highlight.x, y: highlight.y, plane: highlight.level ?? this.level }), TILE_SLOT, 0);
        }
    }

    /** What the entries of the game's menu are about, first what a click takes: who and what is there, the tile, scenery without a name. */
    pointed(entries: readonly SimpleMenuEntry[]): ReplayHighlight[] {
        const { client, level } = this;
        const things: ReplayHighlight[] = [];
        const nameless: ReplayHighlight[] = [];
        let tile: ReplayHighlight | undefined;
        for (const { option, targetType, targetId, playerServerId, npcServerId, mapX, mapY } of entries) {
            const [x, y] = [ClientState.baseX + (mapX ?? 0), ClientState.baseY + (mapY ?? 0)];
            if (targetType === MenuTargetType.PLAYER && playerServerId !== undefined) {
                const player = this.player(playerServerId);
                if (player) things.push(player);
            } else if (targetType === MenuTargetType.NPC && npcServerId !== undefined) {
                const ecsId = client.npcEcs.getEcsIdForServer(npcServerId);
                const name = ecsId === undefined || ecsId < 0 ? undefined : npcName(client, ecsId);
                if (!name) continue;
                const at = npcPosition(client, ecsId!);
                things.push({ kind: "npc", id: npcServerId, name, x: Math.floor(at.x), y: Math.floor(at.z) });
            } else if (targetType === MenuTargetType.LOC && targetId !== undefined) {
                const name = objectName(client, targetId);
                (name ? things : nameless).push({ kind: "object", id: targetId, name, x, y, level: this.objectAt(targetId, x, y)?.plane ?? level });
            } else if (option === "Walk here" && x > 0 && y > 0) tile = { kind: "tile", x, y, level };
        }
        const all = new Map([...things, ...(tile ? [tile] : []), ...nameless].map((highlight) => [highlightKey(highlight), highlight]));
        return [...all.values()];
    }

    player(serverId: number): ReplayHighlight | undefined {
        const { playerEcs } = this.client;
        const index = playerEcs.getIndexForServerId(serverId);
        const name = index === undefined ? undefined : plain(playerEcs.getName(index));
        return name ? { kind: "player", name, x: playerEcs.getX(index!) >> 7, y: playerEcs.getY(index!) >> 7 } : undefined;
    }

    private get level(): number {
        const { playerEcs, controlledPlayerServerId } = this.client;
        const index = playerEcs.getIndexForServerId(controlledPlayerServerId);
        return index === undefined ? 0 : playerEcs.getLevel(index);
    }

    private objectAt(id: number, x: number, y: number, level?: number): SceneLoc | undefined {
        for (const plane of level === undefined ? [this.level, ...LEVELS] : [level]) {
            const loc = this.client.sceneGeometry?.locsAtTile(x, y, plane).find((other) => other.id === id);
            if (loc) return loc;
        }
        return undefined;
    }

    private nearest(wanted: { name: string; x?: number; y?: number }, near?: { x?: number; y?: number }): number | undefined {
        const { client } = this;
        const { playerEcs } = client;
        const self = playerEcs.getIndexForServerId(client.controlledPlayerServerId);
        const x = wanted.x ?? near?.x ?? (self === undefined ? 0 : playerEcs.getX(self) / 128);
        const y = wanted.y ?? near?.y ?? (self === undefined ? 0 : playerEcs.getY(self) / 128);
        let best: { id: number; away: number } | undefined;
        for (const ecsId of client.npcEcs.getAllActiveIds()) {
            if (npcName(client, ecsId)?.toLowerCase() !== wanted.name.toLowerCase()) continue;
            const at = npcPosition(client, ecsId);
            const away = Math.hypot(at.x - x, at.z - y);
            if (!best || away < best.away) best = { id: client.npcEcs.getServerId(ecsId), away };
        }
        return best?.id;
    }
}
