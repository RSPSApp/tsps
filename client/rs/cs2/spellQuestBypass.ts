import { Opcodes } from "./Opcodes";
import type { Script } from "./Script";

const SPELL_MEETS_QUEST_REQUIREMENT = 4128;
const SPELL_REQUIRED_QUEST_PARAM = 1189;
// Unused in revision 242. PacketSender sends the world setting here, and
// the RuneLite gateway installs the same guard in its cached script.
const VARP_BYPASS_SPELL_QUEST_REQUIREMENTS = 6244;

/** The native spellbook's quest predicate, called by both its icon and filter scripts. */
export function applySpellQuestBypass(script: Script): void {
    if (script.id !== SPELL_MEETS_QUEST_REQUIREMENT) return;
    if (script.instructions[0] !== Opcodes.ILOAD || script.instructions[1] !== Opcodes.ICONST
        || script.intOperands[1] !== SPELL_REQUIRED_QUEST_PARAM || script.instructions[2] !== Opcodes.OC_PARAM) return;

    // Return true for a bypass world; default worlds run the original script.
    // Prepending keeps all of the original relative branch offsets intact.
    const prefix = [Opcodes.GET_VARP, Opcodes.ICONST, Opcodes.IF_ICMPEQ, Opcodes.ICONST, Opcodes.RETURN];
    const instructions = new Int32Array(prefix.length + script.instructions.length);
    const operands = new Int32Array(instructions.length);
    instructions.set(prefix);
    instructions.set(script.instructions, prefix.length);
    operands.set([VARP_BYPASS_SPELL_QUEST_REQUIREMENTS, 0, 2, 1, 0]);
    operands.set(script.intOperands, prefix.length);
    script.instructions = instructions;
    script.intOperands = operands;
    script.stringOperands = [...prefix.map(() => null), ...script.stringOperands];
    const longs = new BigInt64Array(instructions.length);
    longs.set(script.longOperands, prefix.length);
    script.longOperands = longs;
}
