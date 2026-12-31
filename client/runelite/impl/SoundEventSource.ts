import type { Actor } from "@runelite/api/Client";
import { AreaSoundEffectPlayed, SoundEffectPlayed } from "@runelite/api/events";
import { TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import type { SoundEffectSystem, SoundSource } from "../../game/audio/SoundEffectSystem";
import type { OsrsClient } from "../../game/OsrsClient";
import { actorsOf } from "./Actors";
import { scenesOf } from "./Scenes";

/** RuneLite's Constants.CLIENT_TICK_LENGTH. */
const CLIENT_TICK_LENGTH = 20;

function actor(client: OsrsClient, source: SoundSource | undefined): Actor | null {
    if (!source) return null;
    const actors = actorsOf(client);
    return "player" in source ? actors.player(source.player) : actors.at("npc", source.npcSlot);
}

/** Posts SoundEffectPlayed and AreaSoundEffectPlayed before a sound plays; one a plugin consumes doesn't. */
export function bindSoundEvents(
    client: OsrsClient, sounds: Pick<SoundEffectSystem, "beforePlayListeners" | "isMuted">, bus: Pick<EventBus, "hasSubscribers" | "post">,
): void {
    sounds.beforePlayListeners.add((sound) => {
        const { position, radius, delayMs = 0, source, volume } = sound.options;
        // A sound with a volume of its own is a plugin's, which RuneLite says nothing about.
        if (volume !== undefined) return;
        const isArea = position !== undefined && radius !== undefined;
        if (!bus.hasSubscribers(isArea ? AreaSoundEffectPlayed : SoundEffectPlayed)) return;
        if (sounds.isMuted(isArea ? "area" : "effects")) return;
        const by = actor(client, source), delay = Math.round(delayMs / CLIENT_TICK_LENGTH);
        let event: SoundEffectPlayed | AreaSoundEffectPlayed;
        if (isArea) {
            // From the middle of what makes it: half a tile back is the tile the game client gives.
            const tileX = (position.x - 64) >> 7, tileY = (position.y - 64) >> 7;
            const view = scenesOf(client).viewAt(tileX, tileY) ?? actorsOf(client).worldView(TOPLEVEL_WORLD_VIEW);
            const x = tileX - view.getBaseX(), y = tileY - view.getBaseY();
            // Our map draws, and animates, more than the scene. That is too far away to hear.
            if (x < 0 || y < 0 || x >= view.getSizeX() || y >= view.getSizeY()) return;
            event = new AreaSoundEffectPlayed(by, sound.soundId, x, y, radius >> 7, delay);
        } else event = new SoundEffectPlayed(by, sound.soundId, delay);
        bus.post(event);
        if (event.isConsumed()) sound.consumed = true;
    });
}
