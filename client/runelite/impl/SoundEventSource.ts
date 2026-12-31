import type { Actor } from "@runelite/api/Client";
import { AreaSoundEffectPlayed, SoundEffectPlayed } from "@runelite/api/events";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import { ClientState } from "../../game/ClientState";
import type { SoundEffectSystem, SoundSource } from "../../game/audio/SoundEffectSystem";
import type { OsrsClient } from "../../game/OsrsClient";
import { actorsOf } from "./Actors";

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
        const event = isArea
            ? new AreaSoundEffectPlayed(
                by, sound.soundId, (position.x >> 7) - ClientState.baseX, (position.y >> 7) - ClientState.baseY, radius >> 7, delay)
            : new SoundEffectPlayed(by, sound.soundId, delay);
        bus.post(event);
        if (event.isConsumed()) sound.consumed = true;
    });
}
