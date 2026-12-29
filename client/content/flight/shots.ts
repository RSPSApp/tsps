import { placeOf } from "../Air";
import { carrierOf, clawsOf, flightOf, flightOver, isBreath, isDropped, mouthOf, riderOn } from "./Flight";

const TILE = 128;

/**
 * Shots of a rider start where they sit when the shot leaves. The breath of a mount goes straight from the mouth of the head that breathes, in
 * the air and on the ground, and what it drops from its claws. `manager` is the ProjectileManager.
 */
export function changeShot(manager: any, shot: any): any {
    const { source, sourceHeight } = shot, host = manager.renderer, client = host.osrsClient;
    const breath = (npc: () => number | undefined) => ({ ...shot, source: { ...source, actor: undefined }, startPos: 0, start: () => { const from = mouthOf(host, npc(), sourceHeight); return from && { ...from, straight: true }; } });
    if (source.actor) {
        const onGround = () => (source.actor.kind === "npc" ? client.npcEcs.getEcsIdForServer(source.actor.serverId) : undefined);
        return mouthOf(host, onGround(), sourceHeight) ? breath(onGround) : shot;
    }
    const from = flightOver(source.tileX + 0.5, source.tileY + 0.5);
    if (!from) return shot;
    // The flight is made anew for every picture.
    const now = () => flightOf(from.entity);
    // It only drops.
    if (isDropped(shot.projectileId)) return { ...shot, slope: 0, startPos: 0, start: () => now() && clawsOf(now()!) };
    if (isBreath(from, source.tileX + 0.5, source.tileY + 0.5)) return breath(() => now() && carrierOf(client, now()!));
    const rider = riderOn(client, from);
    return { ...shot, start: () => placeOf(host, rider, sourceHeight / TILE) };
}
