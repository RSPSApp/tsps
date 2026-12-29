import type { Script } from "../rs/cs2/Script";
import { DbRow } from "../rs/config/db/DbRow";
import { contentRevision, rowsOf } from "./PluginContent";

// Plugins' quests in the quest list: a row in the game's table of quests, and their varp in the script that asks for a quest's progress.

/** The game's script that gives a quest's progress by its row. */
export const QUEST_PROGRESS_SCRIPT = 4024;
const GET_VARP = 1, RETURN = 21, SWITCH = 60;

type Code = Pick<Script, "instructions" | "intOperands" | "stringOperands" | "longOperands">;
let known: { script: Script; own: Code; cases: Map<number, number>; keys: number[] } | undefined;
let at = -1;

/** The script stays known, so quests that come in later are added to it. */
export function questProgress(script: Script): Script {
    const { instructions, intOperands, stringOperands, longOperands, switches } = script, place = instructions.indexOf(SWITCH);
    if (place < 0 || !switches) return script;
    known = { script, own: { instructions, intOperands, stringOperands, longOperands }, cases: switches[intOperands[place]], keys: [] };
    at = -1;
    syncQuests();
    return script;
}

export function syncQuests(): void {
    if (!known || at === contentRevision()) return;
    at = contentRevision();
    const quests = rowsOf("quest"), { script, own, cases } = known, end = own.instructions.length, place = own.instructions.indexOf(SWITCH);
    for (const key of known.keys) cases.delete(key);
    known.keys = quests.map(({ rowId }) => rowId);
    script.instructions = Int32Array.from([...own.instructions, ...quests.flatMap(() => [GET_VARP, RETURN])]);
    script.intOperands = Int32Array.from([...own.intOperands, ...quests.flatMap(({ varp }) => [varp, 0])]);
    script.stringOperands = [...own.stringOperands, ...quests.flatMap(() => [null, null])];
    script.longOperands = BigInt64Array.from([...own.longOperands, ...quests.flatMap(() => [0n, 0n])]);
    // A jump counts from the instruction after the switch.
    quests.forEach(({ rowId }, i) => cases.set(rowId, end + i * 2 - place - 1));
}

const QUESTS = 0;
/** The columns that the quest list reads. */
const ID = 0, NAMES = [1, 2], TYPE = 4, MEMBERS = 5, DIFFICULTY = 6, LENGTH = 7, POINTS = 17, END = 19, NONE = [34, 35], ONE = [38, 39];

/** Puts the quests of plugins behind the game's own. */
export function addQuestRows(tables: Map<number, DbRow[]>): void {
    const table = tables.get(QUESTS);
    if (!table?.length) return;
    for (const quest of rowsOf("quest")) {
        if (table.some(({ id }) => id === quest.rowId)) continue;
        const row = new DbRow(quest.rowId);
        row.tableId = QUESTS;
        // The list asks for the quests from 1 up to their count, so a new one takes the next number.
        const numbers = [[ID, table.length + 1], [TYPE, 0], [MEMBERS, Number(quest.members)], [DIFFICULTY, quest.difficulty], [LENGTH, quest.length],
            [POINTS, quest.points], [END, quest.endState], ...NONE.map((column) => [column, 0]), ...ONE.map((column) => [column, 1])];
        for (const [columnId, value] of numbers) row.setColumn({ columnId, types: [0], values: [value] });
        for (const columnId of NAMES) row.setColumn({ columnId, types: [36], values: [quest.name] });
        table.push(row);
    }
}
