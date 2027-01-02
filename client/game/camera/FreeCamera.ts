import { ClientState } from "../ClientState";
import type { InputManager } from "../InputManager";
import type { OsrsClient } from "../OsrsClient";
import type { MapManager } from "../MapManager";
import { playerFootprint } from "../scene/ActorFootprint";
import { sampleActorHeightOnPlane, sampleActorStandingHeightForWorldTile } from "../scene/BridgeHeightSampler";
import { clientDisplayState } from "../../rs/cs2/ClientDisplayState";

const UNITS = 128;
const SCENE_TILES = 104;
const CYCLE_MS = 20;
/** After a stall this long the camera doesn't catch up. */
const MAX_CATCH_UP_CYCLES = 32;
/** The speed counts in sixteenths of a unit per cycle. */
const SPEED_STEPS = 16;
/** Turns in 1/2048: forward is 0, and it goes clockwise. */
const QUARTER = 512, EIGHTH = 256;

/** Where the free camera looks: x and y in 1/128 tile of the world, height in tiles, negative up. */
export interface FreeCameraPlace {
    x: number;
    y: number;
    level: number;
    height: number;
}

/** Where a plugin's camera has the player while the free one is on, in tiles. */
export function placeWithoutFreeCamera(client: OsrsClient, maps: MapManager<any>, playerIndex: number) {
    const at = client.getFollowedPosition();
    if (!at) return undefined;
    const x = at.x / UNITS, z = at.y / UNITS, footprint = client.getSpectatedPosition() ? 0 : playerFootprint(client.playerEcs, playerIndex);
    return { x, z, plane: at.level, ground: sampleActorStandingHeightForWorldTile(maps, x, z, at.level, footprint) };
}

type Keys = Pick<InputManager, "isKeyDown" | "isShiftDown">;

/** Which way the held keys go, or -1. Forward wins from back, and left from right. */
function directionOf(keys: Keys): number {
    const along = keys.isKeyDown("KeyW") ? 0 : keys.isKeyDown("KeyS") ? 2 * QUARTER : -1;
    const side = keys.isKeyDown("KeyA") ? -1 : keys.isKeyDown("KeyD") ? 1 : 0;
    if (!side) return along;
    if (along < 0) return (side * QUARTER) & 2047;
    return (along + (along ? -side : side) * EIGHTH) & 2047;
}

/**
 * The game's free camera. It turns around a point of its own instead of the player: W, A, S and D
 * move that point, R and F raise and lower it, Shift does so slowly, and Escape ends it.
 */
export class FreeCamera {
    private on = false;
    private x = 0;
    private y = 0;
    private height = 0;
    private speed = 0;
    private direction = -1;
    private vertical = 0;
    private cycle = -1;
    /** On its way back to the player, whose ground may not be loaded yet. */
    private returning = false;

    constructor(private readonly client: Pick<OsrsClient, "camera" | "camFollowHeight" | "renderer" | "getFollowedPosition">) {}

    get active(): boolean {
        return this.on;
    }

    /** It starts where the camera looks now. */
    setActive(on: boolean): void {
        if (on === this.on) return;
        this.on = on;
        this.speed = 0;
        this.cycle = -1;
        const [x, height, y] = this.client.camera.focalPoint;
        if (on) this.moveTo(x * UNITS, y * UNITS, height * UNITS);
    }

    /** In 1/128 tile of the world. */
    moveTo(x: number, y: number, height: number): void {
        this.x = x;
        this.y = y;
        this.height = height;
        this.returning = false;
    }

    place(): FreeCameraPlace | undefined {
        return this.on ? { x: this.x, y: this.y, level: ClientState.plane, height: this.height / UNITS } : undefined;
    }

    /**
     * Moves it by the keys for the client cycles since the last call. `yaw`: the camera's, in 1/2048
     * turn. Not while it isn't `shown`, such as in a cutscene, which Escape still ends it in.
     */
    update(keys: Keys, yaw: number, shown = true, now = performance.now()): void {
        if (!this.on) return;
        const cycle = Math.floor(now / CYCLE_MS), passed = this.cycle < 0 ? 0 : cycle - this.cycle;
        this.cycle = cycle;
        if (this.returning || !this.inScene(this.x, this.y)) this.returnToPlayer();
        if (shown && !this.returning && passed > 0 && passed <= MAX_CATCH_UP_CYCLES) for (let i = 0; i < passed; i++) this.step(keys, yaw);
        if (keys.isKeyDown("Escape")) this.setActive(false);
    }

    private step(keys: Keys, yaw: number): void {
        const direction = directionOf(keys), vertical = keys.isKeyDown("KeyR") ? -1 : keys.isKeyDown("KeyF") ? 1 : 0;
        let wanted = 0;
        if (direction >= 0 || vertical) {
            wanted = (keys.isShiftDown() ? clientDisplayState.freeCamSlowSpeed : clientDisplayState.freeCamSpeed) * SPEED_STEPS;
            this.direction = direction;
            this.vertical = vertical;
        }
        if (this.speed < wanted) this.speed = Math.min(wanted, this.speed + Math.trunc(wanted / 8));
        else if (this.speed > wanted) this.speed = Math.trunc(this.speed * 9 / 10);

        const distance = Math.trunc(this.speed / SPEED_STEPS);
        if (distance <= 0) return;
        if (this.direction >= 0) {
            const angle = (this.direction + yaw) * Math.PI / 1024;
            const x = this.x + distance * Math.sin(angle), y = this.y + distance * Math.cos(angle);
            // There is nothing to see outside the scene.
            if (this.inScene(x, this.y)) this.x = x;
            if (this.inScene(this.x, y)) this.y = y;
        }
        this.height = Math.min(0, this.height + distance * this.vertical);
    }

    private inScene(x: number, y: number): boolean {
        const column = x / UNITS - ClientState.baseX, row = y / UNITS - ClientState.baseY;
        return column >= 0 && row >= 0 && column < SCENE_TILES && row < SCENE_TILES;
    }

    /** The player went to another scene. */
    private returnToPlayer(): void {
        const { client } = this, player = client.getFollowedPosition();
        if (!player || !this.inScene(player.x, player.y)) return;
        const ground = sampleActorHeightOnPlane(client.renderer.mapManager, player.x / UNITS, player.y / UNITS, player.level);
        this.moveTo(player.x, player.y, ground.height * UNITS - client.camFollowHeight);
        this.returning = !ground.valid;
        this.speed = 0;
    }
}
