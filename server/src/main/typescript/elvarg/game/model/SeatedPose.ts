import type { Player } from "../entity/impl/player/Player";
import { Flag } from "./Flag";

/** Stand, turn, walk and run, as PlayerSession sends them. */
const ANIMATIONS = 7, WALK_LEFT = 4, WEAPON_SLOT = 3, STAND = 808;
const seated = new WeakMap<Player, string>();

/**
 * The pose of somebody who sits on something, or null when they get off. A weapon is held as on the ground: how one
 * stands with it goes along in the place of a side step, which nobody makes while they sit, and a client that knows the
 * pose as a seat (the content row "flyer") has the arms do that. Call it every tick: it only does something when the
 * pose or the weapon is another one.
 */
export function setSeatedPose(player: Player, pose: number | null): void {
    const weapon = pose === null ? null : player.getEquipment().getItems()[WEAPON_SLOT];
    const hold = weapon && weapon.getId() > 0 ? weapon.getDefinition()?.getStandAnim() ?? STAND : -1;
    const key = pose === null ? undefined : `${pose}:${hold}`;
    if (seated.get(player) === key) return;
    if (key) seated.set(player, key);
    else seated.delete(player);
    const animations = pose === null ? null : new Array<number>(ANIMATIONS).fill(pose);
    if (animations && hold >= 0) animations[WALK_LEFT] = hold;
    player.setRenderAnimations(animations as any);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
}
