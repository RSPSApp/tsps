import { Location } from "./Location";
import { CrossFloor } from "../CrossFloor";
import { World } from '../World';
import { Mobile } from "../entity/impl/Mobile";
import { PrivateArea } from "./areas/impl/PrivateArea";
import { BoatManager } from "../content/sailing/BoatManager";
import { CombatPosition } from "../content/combat/CombatPosition";
import { isSeated } from "./SeatedPose";

export class Projectile {
    private start: Location;
    private end: Location;
    private speed: number;
    private projectileId: number;
    private startHeight: number;
    private endHeight: number;
    private lockon: Mobile;
    private lockonTargetIndex: number;
    /** The mobile firing it, when known: the client starts it from where that mobile is drawn. */
    private sourceIndex = 0;
    private delay: number;
    private privateArea: PrivateArea;
    /** The arc's slope at launch (the packet's angle); 16 unless set. */
    private angle = 16;

    constructor(start: Location, end: Location, lockon: Mobile, projectileId: number, delay: number, speed: number,
        startHeight: number, endHeight: number, privateArea: PrivateArea) {
        // Freeze packet coordinates at fire time so later movement/retargets do not
        // mutate the projectile trajectory unexpectedly for observers.
        this.start = start?.clone?.() ?? start;
        this.lockon = lockon;
        this.end = end?.clone?.() ?? end;
        this.projectileId = projectileId;
        this.delay = delay;
        this.speed = speed;
        this.startHeight = startHeight;
        this.endHeight = endHeight;
        this.privateArea = privateArea;
        this.lockonTargetIndex = Projectile.resolveLockonTargetIndex(lockon);
        }

        private static resolveLockonTargetIndex(lockon: Mobile): number {
        if (!lockon) {
            return 0;
        }
        if (typeof (lockon as any).getIndex !== "function" || typeof (lockon as any).isPlayer !== "function") {
            return 0;
        }
        const index = (lockon as any).getIndex();
        if (!Number.isInteger(index) || index < 0) {
            return 0;
        }
        return (lockon as any).isPlayer() ? -(index + 1) : index + 1;
    }

    /**
     * A mobile's Location is the south-west tile of its footprint, so anything bigger
     * than 1x1 (KBD, Jad, Vet'ion...) would fire from - and be shot at - a corner of
     * its body instead of the middle of it.
     */
    public static centreOf(mobile: Mobile): Location {
        const location = mobile.getLocation();
        const offset = (Math.max(1, mobile.getSize()) - 1) >> 1;
        return offset > 0 ? location.transform(offset, offset) : location;
    }

    /**
     * Cycles (20ms) between a projectile being sent and it landing, at the engine's usual
     * 10 per tile (or `perTile`) on top of the launch delay. Flat lifetimes make a projectile
     * cross a boss's whole range as fast as it crosses one tile, which reads as teleporting.
     * Between two mobiles across a boat's deck it is measured at sea, as createProjectile flies it.
     */
    public static arrivalCycles(from: Mobile | Location, to: Mobile | Location, delay: number = 40, perTile: number = 10): number {
        const across = !(from instanceof Location) && !(to instanceof Location) && CombatPosition.acrossDeck(from, to);
        return delay + Projectile.flightDistance(
            across ? Projectile.rootCentreOf(from as Mobile) : Projectile.locationOf(from),
            across ? Projectile.rootCentreOf(to as Mobile) : Projectile.locationOf(to),
            typeof (to as Mobile)?.getLocation === "function" ? to as Mobile : undefined,
        ) * perTile;
    }

    /**
     * The same arrival, in game ticks, for lining a hitsplat up with the projectile: a hit
     * queued this many ticks out shows its splat on the first tick after the projectile lands.
     */
    public static arrivalTicks(from: Mobile | Location, to: Mobile | Location, delay: number = 40, perTile: number = 10): number {
        return Math.ceil(Projectile.arrivalCycles(from, to, delay, perTile) / 30);
    }

    /**
     * Ticks to queue a hit on a player so its splat shows when a projectile ending at `endCycle`
     * lands: a hit N ticks out shows 30 * N cycles after the projectile was sent, and the
     * projectile reaches its target at the end cycle (#1862).
     */
    public static ticksToLand(endCycle: number): number {
        return Math.max(1, Math.ceil(endCycle / 30));
    }

    /**
     * The end the legacy magic shape (delay 0, speed 20, heights 43/31) is normalised to in
     * sendProjectile: launched at 51 and landing at 46 + 10 per tile.
     */
    public static readonly LEGACY_MAGIC_END_BASE = 46;

    /**
     * Horizontal tiles a projectile flies to the nearest tile of the target, ignoring floor delta.
     * The end point is the target's centre tile (rsprox: magic projectiles land against a large target's
     * nearest tile, not its south-west corner).
     */
    public static flightDistance(start: Location, end: Location, victim?: Mobile | null): number {
        const size = Math.max(1, victim?.getSize?.() ?? 1);
        const offset = (size - 1) >> 1;
        const west = end.getX() - offset;
        const south = end.getY() - offset;
        const dx = Math.max(0, west - start.getX(), start.getX() - (west + size - 1));
        const dy = Math.max(0, south - start.getY(), start.getY() - (south + size - 1));
        return Math.max(dx, dy);
    }

    private static locationOf(at: Mobile | Location): Location {
        return at instanceof Location ? at : Projectile.centreOf(at);
    }

        static createProjectile(source: Mobile, victim: Mobile, projectileId: number, delay: number, speed: number,
                            startHeight: number, endHeight: number) {
        // Across a boat's deck (a player aboard shooting a sea creature) the shot flies in the
        // main world, from the tile under the shooter.
        const across = CombatPosition.acrossDeck(source, victim);
        return new Projectile(
            across ? Projectile.rootCentreOf(source) : Projectile.centreOf(source),
            across ? Projectile.rootCentreOf(victim) : Projectile.centreOf(victim),
            victim,
            projectileId,
            delay,
            speed,
            startHeight,
            endHeight,
            across ? null : source.getPrivateArea()
        ).withSource(source);
    }

    /**
     * A projectile that falls onto `victim` (an Ancient burst or barrage): it starts on the victim's south-west
     * tile and ends `size >> 1` tiles north-east of it (RSProx: 102 of 102 Ice Burst projectiles on Inferno
     * monsters of sizes 1 to 4 start on the south-west tile and end 0, 1, 1 and 2 tiles in, so a 4x4's end is
     * not `centreOf`'s). Across a boat's deck it uses the main-world tiles, as createProjectile does.
     */
    static fallingOn(source: Mobile, victim: Mobile, projectileId: number, delay: number, speed: number,
                     startHeight: number, endHeight: number): Projectile {
        const across = CombatPosition.acrossDeck(source, victim);
        const start = across ? BoatManager.rootLocation(victim) : victim.getLocation();
        const inset = Math.max(1, victim.getSize()) >> 1;
        return new Projectile(
            start,
            inset > 0 ? start.transform(inset, inset) : start,
            victim,
            projectileId,
            delay,
            speed,
            startHeight,
            endHeight,
            across ? null : source.getPrivateArea()
        );
    }

    /** `centreOf`, from the main-world tile under a mobile aboard a boat. */
    private static rootCentreOf(mobile: Mobile): Location {
        const location = BoatManager.rootLocation(mobile);
        const offset = (Math.max(1, mobile.getSize()) - 1) >> 1;
        return offset > 0 ? location.transform(offset, offset) : location;
    }

    /**
     * Names the mobile firing it. Its tile is still the packet's source, but the client starts
     * the projectile from where the mobile is drawn: a caster that attacks on the tick it steps
     * into range is still walking there on screen.
     */
    public withSource(source: Mobile | null): Projectile {
        // rsprox: a player's projectile never names its caster (0 of ~450,000 map_projanim
        // sources); live starts it from the caster's tile. NPCs keep theirs (some are recorded so).
        // Checked here, so plugins that build their own projectile from a player (the bone staff,
        // Nex's Soul Split) send none either. A player in a seat is the exception: the client draws them beside
        // their tile, on something that moves, so their shots say who fires them (docs/custom-content.md).
        this.sourceIndex = source && (!source.isPlayer?.() || isSeated(source as any)) ? Projectile.resolveLockonTargetIndex(source) : 0;
        return this;
    }


    /** The same flight with another travel graphic (a white Magic Dart). */
    public withProjectileId(projectileId: number): Projectile {
        this.projectileId = projectileId;
        return this;
    }

    /** Sets the arc's slope at launch: higher is steeper (Zebak's falling fragments use 127). */
    public withAngle(angle: number): Projectile {
        this.angle = Math.max(0, Math.min(255, Math.trunc(angle)));
        return this;
    }

    /** Where along the source tile it starts, in 1/128ths of a tile (the packet's progress); 64 unless set. */
    private progress = 64;

    public withProgress(progress: number): Projectile {
        // The wire field is 16 bits (live sends 370 for the Maggot King's spit, progress in 1/128ths).
        this.progress = Math.max(0, Math.min(0xffff, Math.trunc(progress)));
        return this;
    }

    /** Client cycles added to where it lands, its start unchanged (a slower second shot). */
    private endDelay = 0;

    public withEndDelay(cycles: number): Projectile {
        this.endDelay = Math.max(0, Math.trunc(cycles));
        return this;
    }

    /** Players who see it from any distance: those who see the boat it is fired from. */
    private viewers: ReadonlySet<unknown> = new Set();

    public withViewers(viewers: Iterable<unknown>): Projectile {
        this.viewers = new Set(viewers);
        return this;
    }

    /** The exact relative client-cycle deadlines used by sendProjectile. */
    public getTiming(): { startCycleOffset: number; endCycleOffset: number; legacyMagic: boolean } {
        const legacyMagic = this.delay === 0 && this.speed === 20
            && this.startHeight === 43 && this.endHeight === 31;
        return {
            startCycleOffset: legacyMagic ? 51 : this.delay,
            endCycleOffset: (legacyMagic
                ? Projectile.LEGACY_MAGIC_END_BASE + Projectile.flightDistance(this.start, this.end, this.lockon) * 10
                : this.speed) + this.endDelay,
            legacyMagic,
        };
    }

    public sendProjectile(): void {
        const timing = this.getTiming();
        const resolvedDelay = timing.startCycleOffset;
        const resolvedSpeed = timing.endCycleOffset;

        let recipients = 0;
        let scannedNetworkPlayers = 0;
        let skippedArea = 0;
        let skippedView = 0;
        let skippedTargetView = 0;
        // A shot at sea at someone aboard is seen by the sea tile under them, also from the shore.
        const across = (this.lockon?.getPrivateArea?.() ?? null) !== (this.privateArea ?? null);
        const target = this.lockon && across ? BoatManager.rootLocation(this.lockon) : this.lockon?.getLocation?.();
        World.forEachNetworkPlayer((player) => {
            scannedNetworkPlayers++;
            if (!this.viewers.has(player)) {
                // A deck counts as the main world: people aboard see the shots around them at sea,
                // measured from the tile under them (as sync does).
                const sameArea = player.getPrivateArea() == this.privateArea;
                if (!sameArea && BoatManager.syncArea(player) != this.privateArea) {
                    skippedArea++;
                    return;
                }
                const viewer = sameArea ? player.getLocation() : BoatManager.rootLocation(player);
                // Seen as far as NPCs are: an area that widens that shows their projectiles too.
                const range = Math.max(15, player.getNpcViewDistance?.() ?? 15);
                if (!CrossFloor.projectileVisible(viewer, this.start, range)) {
                    skippedView++;
                    return;
                }
                if (
                    target &&
                    !CrossFloor.projectileVisible(viewer, target, range)
                ) {
                    skippedTargetView++;
                    return;
                }
            }
            recipients++;
            player
                .getPacketSender()
                .sendProjectile(
                    this.start,
                    this.end,
                    0,
                    resolvedSpeed,
                    this.projectileId,
                    this.startHeight,
                    this.endHeight,
                    this.lockonTargetIndex,
                    resolvedDelay,
                    this.angle,
                    this.progress,
                    this.sourceIndex || null
                );
        });
        if (process.env.PROJECTILE_DEBUG === "1") {
            console.log(
                `[projectile.send] id=${this.projectileId} recipients=${recipients} scanned=${scannedNetworkPlayers} skippedArea=${skippedArea} skippedView=${skippedView} skippedTargetView=${skippedTargetView} start=(${this.start.getX()},${this.start.getY()},${this.start.getZ?.() ?? 0}) end=(${this.end.getX()},${this.end.getY()},${this.end.getZ?.() ?? 0})`
            );
        }
    }
}
