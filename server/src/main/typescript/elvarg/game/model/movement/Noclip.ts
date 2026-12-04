/**
 * The owner's noclip flag (::noclip, plugins/commands/AdminCommands.plugin.js). It is a per-player attribute, not persisted:
 * a flagged player's own steps and routes ignore collision; every other mobile is unchanged. The key is the one the command
 * sets. An NPC carrying FLYING_FLAG ignores collision too: a flyer over ground nothing can walk on.
 */
export const NOCLIP_ATTRIBUTE = "admin:noclip";

export const FLYING_FLAG = "movement:flying";

/** Whether this mobile is a player whose owner noclip is on, or a flying NPC. */
export function isNoclip(mobile: any): boolean {
    if (mobile?.isNpc?.() === true) return mobile.hasFlag?.(FLYING_FLAG) === true;
    return mobile?.isPlayer?.() === true && mobile.getAsPlayer().getAttribute(NOCLIP_ATTRIBUTE) === true;
}
