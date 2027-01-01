import { Player } from '../game/entity/impl/player/Player'
import type { Mobile } from '../game/entity/impl/Mobile'
import { Sound } from '../game/Sound'
import { World } from './World'
import { Location } from './model/Location'
export class Sounds {
    private static readonly knownSoundsByName = Sounds.buildKnownSoundsByName();
    private static readonly knownSoundsById = Sounds.buildKnownSoundsById();

    private static buildKnownSoundsByName(): ReadonlyMap<string, Sound> {
        const entries = Object.entries(Sound)
            .filter(([, value]) => value instanceof Sound)
            .map(([name, value]) => [name, value as Sound] as const);
        return new Map(entries);
    }

    private static buildKnownSoundsById(): ReadonlyMap<number, Sound> {
        const byId = new Map<number, Sound>();
        for (const sound of Sounds.knownSoundsByName.values()) {
            if (!byId.has(sound.getId())) {
                byId.set(sound.getId(), sound);
            }
        }
        return byId;
    }

    private static resolvePlayer(entity: unknown): Player | null {
        const candidate = entity as any;
        if (!candidate) {
            return null;
        }

        // Mobile-like source.
        if (typeof candidate.isPlayer === "function" && candidate.isPlayer()) {
            return typeof candidate.getAsPlayer === "function" ? (candidate.getAsPlayer() as Player) : null;
        }

        // Player-like source.
        if (typeof candidate.getPacketSender === "function" && typeof candidate.getUsername === "function") {
            return candidate as Player;
        }

        return null;
    }

    public static sendSound(entity: unknown, sound: Sound) {
        if (!sound) {
            return;
        }
        const player = Sounds.resolvePlayer(entity);
        if (player) {
            if (!(player.isUnwatchedBot?.() ?? player.isPlayerBot?.())) {
                player
                    .getPacketSender()
                    .sendSoundEffect(sound.getId(), sound.getLoopType(), sound.getDelay(), sound.getClientVolume());
            }
            return;
        }

        const location = (entity as any)?.getLocation?.();
        if (location) {
            Sounds.playAreaSound({
                soundId: sound.getId(),
                source: entity,
                x: location.getX(),
                y: location.getY(),
                level: location.getZ(),
                loops: sound.getLoopType(),
                delay: sound.getDelay(),
            });
        }
    }

    public static sendSoundEffect(player: Player, soundId: number, loopType: number, delay: number, volume: number) {
        player.getPacketSender().sendSoundEffect(soundId, loopType, delay, volume);
    }

    /**
     * A sound at an entity's own tile. Live sends most melee special attacks this way (an area
     * sound with range 5), so players standing nearby hear them too. Use `sendSound` for the
     * private synth variant.
     */
    public static playAreaSoundAt(entity: unknown, sound: Sound, radius = 5): void {
        if (!sound) return;
        const location = (entity as any)?.getLocation?.();
        if (!location) return;
        const level = typeof location.getZ === "function" ? location.getZ() : 0;
        Sounds.playAreaSound({
            soundId: sound.getId(),
            source: entity,
            x: location.getX(),
            y: location.getY(),
            level,
            loops: sound.getLoopType(),
            delay: sound.getDelay(),
            radius,
        });
    }

    /** Live plays an attack on a player as an area sound this far round the attacker's tile. */
    public static readonly PLAYER_ATTACK_SOUND_RADIUS = 10;

    /**
     * A player's swing, shot or cast, as live delivers it. On an npc it is the attacker's private synth
     * and nobody else hears it (rsprox 458 tick 33, whip). On a player it is one area sound at the
     * attacker's tile, which the attacker hears too, with no synth (rsprox 1592 tick 450, 2787 tick 413,
     * 3277 tick 2007). A special attack, and an npc's attack, keep their own delivery. #3241
     */
    public static playAttackSound(attacker: Mobile, target: Mobile, sound: Sound): void {
        if (attacker.isSpecialActivated()) Sounds.sendSound(attacker, sound);
        else Sounds.playSwingSound(attacker, target, sound);
    }

    /** `playAttackSound`'s ordinary delivery, also for a special that is recorded with it. */
    public static playSwingSound(attacker: Mobile, target: Mobile, sound: Sound): void {
        if (attacker.isPlayer() && target?.isPlayer?.()) Sounds.playAreaSoundAt(attacker, sound, Sounds.PLAYER_ATTACK_SOUND_RADIUS);
        else Sounds.sendSound(attacker, sound);
    }

    /**
     * A special attack's private sound: the attacker hears it and so does a player it strikes, but nobody
     * watching. For the specials recorded from the struck player's side (rsprox 241/900122 ticks 492 and 1853).
     */
    public static sendSoundToFighters(attacker: Mobile, target: Mobile, sound: Sound): void {
        Sounds.sendSound(attacker, sound);
        if (target !== attacker && attacker.isPlayer() && target?.isPlayer?.()) Sounds.sendSound(target, sound);
    }

    public static playAreaSound(options: {
        soundId: number;
        x: number;
        y: number;
        level?: number;
        loops?: number;
        delay?: number;
        radius?: number;
        attenuation?: number;
        /** Entity whose private-area boundary owns this sound. */
        source?: unknown;
        exclude?: Player;
    }): void {
        if (!(options.soundId > 0)) return;
        const level = options.level ?? 0;
        const radius = Math.max(0, Math.min(31, options.radius ?? 0));
        const broadcastRadius = Math.max(15, radius + 1);
        const source = options.source as { getPrivateArea?: () => unknown } | undefined;
        const sourceArea = source?.getPrivateArea?.();
        const send = (player: Player) => {
            player.getPacketSender().sendAreaSound(
                options.soundId,
                options.x,
                options.y,
                level,
                options.loops,
                options.delay,
                radius,
                options.attenuation,
            );
        };
        for (const player of World.getPlayers()) {
            if ((player.isUnwatchedBot?.() ?? player.isPlayerBot?.()) || player === options.exclude) continue;
            if (source?.getPrivateArea && player.getPrivateArea() !== sourceArea) continue;
            const location = player.getLocation();
            if (location.getZ() !== level || Math.max(
                Math.abs(location.getX() - options.x),
                Math.abs(location.getY() - options.y),
            ) > broadcastRadius) continue;
            send(player);
        }
        World.forEachObserver(new Location(options.x, options.y, level), (observer) => {
            if (!source?.getPrivateArea || observer.getPrivateArea() === sourceArea) send(observer);
        });
    }

    public static resolveKnownSound(token: string | number): Sound | null {
        if (typeof token === "number" && Number.isInteger(token)) {
            return Sounds.knownSoundsById.get(token) ?? null;
        }

        if (typeof token !== "string") {
            return null;
        }

        const normalized = token.trim().toUpperCase().replace(/^SOUND\./, '');
        if (normalized.length === 0) {
            return null;
        }

        if (/^\d+$/.test(normalized)) {
            return Sounds.knownSoundsById.get(Number.parseInt(normalized, 10)) ?? null;
        }

        return Sounds.knownSoundsByName.get(normalized) ?? null;
    }

    public static knownSoundNames(): ReadonlyArray<string> {
        return [...Sounds.knownSoundsByName.keys()].sort();
    }
}
