import { VARBIT_COMBATLEVEL_TRANSMIT, VARC_COMBAT_LEVEL } from "../common/vars";
import type { VarManager } from "../rs/config/vartype/VarManager";
import { rowsOf } from "./PluginContent";

// The player's own combat level for the game's scripts. The game keeps it in a varbit of seven bits, which is enough for its own 126. With a
// skill of a plugin that counts too it can be higher: the scripts that ask for the varbit then get the whole level.

/** The most that the varbit can say. */
const MOST_IN_VARBIT = 127;

/** The summary's script (account_summary_update_combatlevel) reads the varcint, the combat tab's (combat_interface_setup) the varbit. */
export function setCombatLevel(vars: VarManager, level: number): void {
    const before = vars.getVarcInt(VARC_COMBAT_LEVEL);
    vars.setVarcInt(VARC_COMBAT_LEVEL, level);
    const told = vars.setVarbit(VARBIT_COMBATLEVEL_TRANSMIT, Math.min(level, MOST_IN_VARBIT));
    // From 127 on the varbit stays the same, so the scripts that wait for it have to hear of a new level here.
    if (!told && before !== level) vars.announceVarbit(VARBIT_COMBATLEVEL_TRANSMIT);
}

export const varbitForScript = (vars: VarManager, id: number): number =>
    id === VARBIT_COMBATLEVEL_TRANSMIT && rowsOf("combatSkill").length ? Math.max(vars.getVarcInt(VARC_COMBAT_LEVEL), vars.getVarbit(id)) : vars.getVarbit(id);
