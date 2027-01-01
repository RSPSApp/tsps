import { createScriptEvent } from "../../rs/cs2/Cs2Vm";
import { packWorldMapCoord } from "../../rs/map/WorldMapArea";
import { ClientState } from "../ClientState";
import { clientOwnedOps } from "../menu/ClientOwnedOps";
import type { OsrsClient } from "../OsrsClient";

/**
 * Cache scripts that nothing calls: the client starts them itself, by their trigger. These three move the highlights of the
 * hovered, current and destination tile (All Settings 172, 175 and 178, docs/settings.md); each checks its own setting.
 */
const DESTINATION_SCRIPT = 5209; // trigger 47
const HOVERED_TILE_SCRIPT = 5197; // trigger 48
const PLAYER_STEP_SCRIPT = 5203; // trigger 49
const NO_TILE = -1;

type TriggerClient = Pick<OsrsClient, "isLoggedIn" | "getControlledPlayerMovementTile" | "selectedSceneTile" | "cs2Vm">;

export class TileTriggers {
    private hovered = NO_TILE;
    private current = NO_TILE;
    private destination = NO_TILE;

    constructor(private readonly client: TriggerClient) {}

    /** Every client cycle: starts the script of each tile that is another one than in the cycle before. */
    tick(): void {
        const own = this.client.isLoggedIn() ? this.client.getControlledPlayerMovementTile() : undefined;
        if (!own) {
            this.hovered = this.current = this.destination = NO_TILE;
            return;
        }
        const mouse = this.client.selectedSceneTile;
        const hovered = pack(mouse?.tileX, mouse?.tileY, mouse?.plane);
        const current = pack(own.tileX, own.tileY);
        const destination = pack(ClientState.destinationWorldX, ClientState.destinationWorldY);
        if (current !== this.current) this.run(PLAYER_STEP_SCRIPT, NO_TILE);
        // Without a tile, as at the walk's end, the scripts only take the last highlight away.
        if (destination !== this.destination) this.run(DESTINATION_SCRIPT, destination);
        if (hovered !== this.hovered) this.run(HOVERED_TILE_SCRIPT, hovered);
        this.hovered = hovered;
        this.current = current;
        this.destination = destination;
    }

    /** `tile` is what the script reads as `tile_coord`. */
    private run(scriptId: number, tile: number): void {
        const before = clientOwnedOps.tileTarget;
        clientOwnedOps.tileTarget = { packed: tile };
        this.client.cs2Vm.runScriptEvent(createScriptEvent({ args: [scriptId] }));
        clientOwnedOps.tileTarget = before;
    }
}

function pack(x = 0, y = 0, plane = ClientState.plane): number {
    return x > 0 && y > 0 ? packWorldMapCoord({ x, y, plane }) : NO_TILE;
}
