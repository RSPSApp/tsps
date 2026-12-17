import type { OsrsClient } from "../../OsrsClient";
import { clamp, lerp } from "../../../common/utils/MathUtil";
import type { HdWindProfile } from "./HdWindProfiles";

export const HD_WIND_ACTOR_LIMIT = 50;
export const HD_WIND_UNIFORM_FLOATS = (HD_WIND_ACTOR_LIMIT + 1) * 4;

interface WindOptions {
    windDisplacement: boolean;
    characterDisplacement: boolean;
}

interface WindHost {
    playerPosUni: ArrayLike<number>;
    getPlayerRawPlane(): number;
    osrsClient: Partial<Pick<OsrsClient, "playerEcs" | "npcEcs" | "controlledPlayerServerId">>;
}

const PLAYER_RADIUS = 1.33 * 1.25;
const CALM_WIND: HdWindProfile = { speed: 15, strength: 0, angle: 0, ceiling: 1280 };
const TRANSITION_MS = 3000;
const TELEPORT_TILES = 41;

export function hdWindMode(options: WindOptions): number {
    return Number(options.windDisplacement) | (Number(options.characterDisplacement) << 1);
}

/** Shared by visible/depth passes so cached world shadows use the same plant positions. */
export class HdWind {
    readonly params = new Float32Array(4);
    readonly actors = new Float32Array(HD_WIND_ACTOR_LIMIT * 4);
    private time?: number;
    private phase = 0;
    private playerX = 0;
    private playerZ = 0;
    private plane = 0;
    private instantTransition = false;
    private target = CALM_WIND;
    private transition?: { started: number; from: HdWindProfile };

    private sample(now: number): HdWindProfile {
        const transition = this.transition;
        const target = this.target;
        if (!transition) return target;
        const t = clamp((now - transition.started) / TRANSITION_MS, 0, 1);
        if (t === 1) {
            this.transition = undefined;
            return target;
        }
        const from = transition.from;
        const eased = t * t * (3 - 2 * t);
        return {
            speed: lerp(from.speed, target.speed, eased),
            strength: lerp(from.strength, target.strength, eased),
            angle: lerp(from.angle, target.angle, eased),
            ceiling: lerp(from.ceiling, target.ceiling, eased),
        };
    }

    update(host: WindHost, options: WindOptions, now: number, profile = CALM_WIND, instantTransition = false,
        plane = host.getPlayerRawPlane()): void {
        const playerX = host.playerPosUni[0], playerZ = host.playerPosUni[1];
        const teleported = Math.max(Math.abs(playerX - this.playerX), Math.abs(playerZ - this.playerZ),
            Math.abs(plane - this.plane)) >= TELEPORT_TILES;
        if (profile !== this.target) {
            this.transition = this.time === undefined || teleported || instantTransition || this.instantTransition
                ? undefined
                : { started: now, from: this.sample(now) };
            this.target = profile;
        }
        this.playerX = playerX;
        this.playerZ = playerZ;
        this.plane = plane;
        this.instantTransition = instantTransition;
        const { speed, strength, angle, ceiling } = this.sample(now);
        if (this.time !== undefined) this.phase += Math.max(0, (now - this.time) / 1000) * speed;
        this.time = now;
        this.params[0] = this.phase;
        this.params[1] = options.windDisplacement ? strength / 128 * (1280 / Math.max(1, ceiling)) : 0;
        this.params[2] = angle * Math.PI / 180;
        this.params[3] = 0;
        if (!options.characterDisplacement) return;

        const { playerEcs, npcEcs, controlledPlayerServerId } = host.osrsClient;
        const localPlayer = playerEcs?.getIndexForServerId?.(controlledPlayerServerId ?? -1);
        const nearby: { x: number; z: number; radius: number; distance: number }[] = [];
        const add = (x: number, z: number, radius: number) => {
            const distance = Math.abs(x - playerX) + Math.abs(z - playerZ);
            if (distance <= 24 && radius > 0) nearby.push({ x, z, radius, distance });
        };
        if (localPlayer !== undefined && playerEcs!.getWorldViewId(localPlayer) < 0) add(playerX, playerZ, PLAYER_RADIUS);
        if (playerEcs) for (let i = 0; i < playerEcs.size(); i++) {
            if (i === localPlayer || playerEcs.getServerIdForIndex(i) === undefined || playerEcs.getLevel(i) !== plane ||
                playerEcs.getWorldViewId(i) >= 0) continue;
            add(playerEcs.getX(i) / 128, playerEcs.getY(i) / 128, PLAYER_RADIUS);
        }
        npcEcs?.forEachActive(i => {
            if (!npcEcs.isLinked(i) || npcEcs.getLevel(i) !== plane || npcEcs.getWorldViewId(i) >= 0) return;
            add(npcEcs.getWorldX(i) / 128, npcEcs.getWorldY(i) / 128, Math.min(4, npcEcs.getSize(i) * 0.7));
        });
        nearby.sort((a, b) => a.distance - b.distance);
        const count = Math.min(nearby.length, HD_WIND_ACTOR_LIMIT);
        for (let i = 0; i < count; i++) {
            const actor = nearby[i], offset = i * 4;
            this.actors[offset] = actor.x;
            this.actors[offset + 1] = actor.z;
            this.actors[offset + 2] = actor.radius;
            this.actors[offset + 3] = plane;
        }
        this.params[3] = count;
    }
}
