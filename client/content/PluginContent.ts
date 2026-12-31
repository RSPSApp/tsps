import { check } from "../../server/plugins/world/ClientContentRows.js";

/** A skill next to the game's own, in the skills tab. */
export type SkillRow = {
    kind: "skill";
    /** The stat's number, as Skill.register on the server has it. */
    clientId: number;
    name: string;
    /** The sprite in the skills tab, 25 by 25. */
    icon: number;
    /** What a click on it says to the server, such as "::frostcraft guide". */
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
};

/** The standard side-tab slot whose icon changes while a listed interface is mounted. */
export type SideTabRow = { kind: "sideTab"; slot: number; groups: number[]; icon: number };

export type ContentRow = SkillRow | CombatSkillRow | QuestRow | OrbRow | SideTabRow;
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
        if (check(row)) continue;
        if (row.kind === "orb" && rowsOf("orb").some(orb => orb.name === row.name)) continue;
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
