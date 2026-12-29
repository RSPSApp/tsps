import type { Player } from "../entity/impl/player/Player";
import { Flag } from "./Flag";

/** Stand, turn, walk and run, as PlayerSession sends them. */
const ANIMATIONS = 7, WALK_LEFT = 4, WEAPON_SLOT = 3, STAND = 808;
/** Who sits: `applied` is what the seat put on, `prior` what they had before it. */
const seated = new WeakMap<Player, { key: string; prior: number[] | null; applied: number[] }>();

/**
 * The pose of somebody who sits on something, or null when they get off. A weapon is held as on the ground: how one
 * stands with it goes along in the place of a side step, which nobody makes while they sit, and a client that knows the
 * pose as a seat (the content row "flyer") has the arms do that. Call it every tick: it only does something when the
 * pose or the weapon is another one. Getting off gives back what they had, unless something else changed it since.
 */
export function setSeatedPose(player: Player, pose: number | null): void {
    const seat = seated.get(player), now = player.getRenderAnimations();
    if (pose === null) {
        if (!seat) return;
        seated.delete(player);
        if (now !== seat.applied) return;
        player.setRenderAnimations(seat.prior);
        player.getUpdateFlag().flag(Flag.APPEARANCE);
        return;
    }
    const weapon = player.getEquipment().getItems()[WEAPON_SLOT];
    const hold = weapon && weapon.getId() > 0 ? weapon.getDefinition()?.getStandAnim() ?? STAND : -1;
    const key = `${pose}:${hold}`;
    if (seat?.key === key) return;
    const applied = new Array<number>(ANIMATIONS).fill(pose);
    if (hold >= 0) applied[WALK_LEFT] = hold;
    seated.set(player, { key, prior: seat && now === seat.applied ? seat.prior : now, applied });
    player.setRenderAnimations(applied);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
}
