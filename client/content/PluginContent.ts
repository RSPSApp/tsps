// What installed plugins add to the client, as data: the server sends rows (server/plugins/world/ClientContent.plugin.js) and the files in this
// folder have the code for each kind. A plugin never brings code to the browser. This file loads nothing else, so everything can ask it.

/** A skill next to the game's own, in the skills tab. */
export type SkillRow = {
    kind: "skill";
    /** The stat's number, as Skill.register on the server has it. */
    clientId: number;
    name: string;
    /** The sprite in the skills tab, 25 by 25. */
    icon: number;
    /** What a click on it says to the server, such as "::familiar guide". */
    guide?: string;
};

/** A skill that counts for the combat level: the client can't work that out and takes its own level from the server. */
export type CombatSkillRow = { kind: "combatSkill"; clientId: number };

/** A quest in the quest list, with its number there (`id`). The varp has its progress; `endState` in it is done. */
export type QuestRow = { kind: "quest"; rowId: number; id: number; name: string; endState: number; varp: number; points: number; members: boolean; difficulty: number; length: number };

/** An orb at the minimap that shows how much of a skill is left. */
export type OrbRow = {
    kind: "orb";
    name: string;
    /** The skill whose level it shows. */
    skill: number;
    /** Sprites: the full ball, the empty one that comes over it from above, and the picture on it. */
    ball: number;
    empty: number;
    icon: number;
    /** It is bright while one of these interfaces is in the side tab; without them always. */
    awake?: number[];
    /** What a click says to the server, and the options of a right click with what those say. */
    press: string;
    target: string;
    options: [option: string, says: string][];
    /** What "Interact" on your own follower says: it opens at once then, without walking to it. */
    interact?: string;
};

/** Interfaces that get a side tab of their own while they are open there: in the corner, with this sprite as its picture. */
export type SideTabRow = { kind: "sideTab"; groups: number[]; icon: number };

/** A number on the picture of each item whose name has this pattern (a regular expression): its first group. */
export type ItemMarkRow = { kind: "itemMark"; pattern: string };

/** A place on a model, in 1/128 tile: ahead of the middle, up from the feet and to the left. */
export type SpotRow = { ahead: number; up?: number; aside?: number };

/** Creatures that a player flies on. The server moves a deck (BoatManager) with this configuration number and puts rider and mount on it. */
export type FlyerRow = {
    kind: "flyer";
    config: number;
    /** The NPC types of each: as it stands, fights, flies, comes down and falls. `saddle`: where its rider sits; `mouths`: where its shots leave, by head. */
    mounts: { stands: number; fights?: number; flies: number; lands: number; falls?: number; saddle?: SpotRow; mouths?: Required<SpotRow>[] }[];
    /** The riding poses (setSeatedPose on the server), by animation: how far up and ahead they have a rider. */
    poses: Record<string, { up: number; ahead: number }>;
    /** Climbing on or off, by animation: how far to the left the rider is in each frame, in 1/128 tile. */
    climbs?: Record<string, number[]>;
    /** The animation of a rider who falls off. */
    tumble?: number;
    /** A graphic that is dropped straight down from the claws. */
    drops?: number;
};

/** NPCs that take orders, aimed from an interface or given from above. content/command has it. */
export type CommandViewRow = {
    kind: "commandView";
    /** The interface with the orders: its hidden text `state` says who is out (CommandView.ts), button `buttons` + i gives order i. */
    group: number;
    state: number;
    buttons: number;
    /** The pictures of the orders that are aimed, from component `icons` on: [plain, while it waits for its target]. */
    icons: number;
    images: [plain: number, chosen: number][];
    /** What each button does, for the box at the mouse. */
    hints: string[][];
    /** The rows of the list in the interface: the first component, how many each has, and which of those take the click. */
    list: { first: number; each: number; clicks: number[] };
    /** The command that every order goes to, such as "::company". */
    says: string;
    /** The item on the picture for the player. */
    item: number;
    /** The orb that opens the list of all of them, by its name, and the row of the list that is left to that orb. */
    orb?: string;
    own?: { key: string; says: string };
};

export type ContentRow = SkillRow | CombatSkillRow | QuestRow | OrbRow | SideTabRow | ItemMarkRow | FlyerRow | CommandViewRow;
type Kind = ContentRow["kind"];

const rows = new Map<Kind, ContentRow[]>();
let revision = 0;

/** Changes when rows come in or go. */
export const contentRevision = (): number => revision;

export const rowsOf = <K extends Kind>(kind: K): Extract<ContentRow, { kind: K }>[] => (rows.get(kind) ?? []) as Extract<ContentRow, { kind: K }>[];

export function clearPluginContent(): void {
    if (rows.size) revision++;
    rows.clear();
}

/** A row `{ kind: "reset" }` starts a new list; the server sends one row in a packet. */
export function loadPluginContent(added: readonly unknown[]): void {
    for (const row of added as ({ kind: "reset" } | ContentRow)[]) {
        if (row?.kind === "reset") { clearPluginContent(); continue; }
        if (typeof row?.kind !== "string") continue;
        rows.set(row.kind, [...rows.get(row.kind) ?? [], row]);
        revision++;
    }
}

/** Works something out again only when the rows changed. */
export function fromRows<T>(work: () => T): () => T {
    let at = -1, known: T;
    return () => {
        if (at !== revision) { known = work(); at = revision; }
        return known;
    };
}
