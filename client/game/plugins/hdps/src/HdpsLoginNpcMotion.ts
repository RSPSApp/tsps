import type { CollisionFlagAtFn, OsrsRouteFinder32 } from "../../../movement/OsrsRouteFinder32";
import type { CosmeticNpc } from "../../ScenePresentation";
import type { SeqType } from "../../../../rs/config/seqtype/SeqType";

const FINE_TILE = 128;
const WALK_STEP = 4;
// The shared route finder applies ordinary scenery masks; title NPCs also honor NPC-only blockers.
const BLOCK_NPCS = 0x80000;

type Pose = { id: number; frames: number; lengths?: readonly number[] };
type Point = readonly [x: number, z: number];

export function hdpsTitleNpcPose(sequence: SeqType | undefined): Pose | undefined {
    if (!sequence) return undefined;
    const frames = sequence.isSkeletalSeq() ? sequence.getSkeletalDuration() : sequence.frameIds?.length ?? 0;
    if (frames <= 0) return undefined;
    return { id: sequence.id, frames, lengths: sequence.isSkeletalSeq() ? undefined : sequence.frameLengths };
}

type MotionOptions = {
    origin: Point;
    size: number;
    radius: number;
    rotationSpeed: number;
    idle?: Pose;
    walk?: Pose;
};

/** A local visual actor with its own title clock and no gameplay movement. */
export class HdpsLoginNpcMotion {
    private path: Point[] = [];
    private waypoint = 0;
    private x: number;
    private z: number;
    private previousX: number;
    private previousZ: number;
    private rotation: number;
    private previousRotation: number;
    private pose?: Pose;
    private frame = 0;
    private frameCycle = 0;

    constructor(readonly actor: CosmeticNpc, private readonly options: MotionOptions, private tick: number,
        private readonly random = Math.random) {
        this.x = this.previousX = options.origin[0] * FINE_TILE;
        this.z = this.previousZ = options.origin[1] * FINE_TILE;
        this.rotation = this.previousRotation = actor.rotation;
        this.pose = options.idle;
        actor.seqId = this.pose?.id ?? -1;
    }

    advance(now: number, routes: OsrsRouteFinder32, collision: CollisionFlagAtFn): void {
        while (this.tick < Math.floor(now)) {
            this.tick++;
            this.previousX = this.x; this.previousZ = this.z; this.previousRotation = this.rotation;
            if (this.waypoint >= this.path.length) this.tryWander(routes, collision);
            const destination = this.path[this.waypoint];
            if (destination) this.walk(destination);
            this.animate(destination ? this.options.walk ?? this.options.idle : this.options.idle);
        }
        const fraction = now - Math.floor(now);
        this.actor.x = (this.previousX + (this.x - this.previousX) * fraction) / FINE_TILE + this.options.size / 2;
        this.actor.y = (this.previousZ + (this.z - this.previousZ) * fraction) / FINE_TILE + this.options.size / 2;
        const turn = ((this.rotation - this.previousRotation + 3072) & 2047) - 1024;
        this.actor.rotation = Math.round(this.previousRotation + turn * fraction) & 2047;
        this.actor.seqId = this.pose?.id ?? -1;
        this.actor.frameId = this.frame;
    }

    private tryWander(routes: OsrsRouteFinder32, collision: CollisionFlagAtFn): void {
        const { radius, origin: [originX, originZ], size } = this.options;
        // Fsy.p rolls only on an idle client tick and chooses offsets from the current tile.
        if (radius === 0 || this.random() * 300 >= 1) return;
        const startX = this.x / FINE_TILE, startZ = this.z / FINE_TILE;
        const x = startX + Math.round(this.random() * 6 - 3), z = startZ + Math.round(this.random() * 6 - 3);
        if ((x === startX && z === startZ) || Math.abs(x - originX) > radius || Math.abs(z - originZ) > radius) return;
        const flags: CollisionFlagAtFn = (plane, tx, tz) => {
            if (tx < originX - radius || tx >= originX + radius + size ||
                tz < originZ - radius || tz >= originZ + radius + size) return -1;
            const value = collision(plane, tx, tz);
            return value & BLOCK_NPCS ? -1 : value;
        };
        const points = routes.findRoute(startX, startZ, x, z, size, this.actor.plane, flags, false);
        this.path = Array.from({ length: points }, (_, index) => [routes.outX[index] * FINE_TILE, routes.outY[index] * FINE_TILE]);
        this.waypoint = 0;
    }

    private walk([x, z]: Point): void {
        const dx = x - this.x, dz = z - this.z;
        const facing = Math.round(Math.atan2(-Math.sign(dx), -Math.sign(dz)) * 1024 / Math.PI) & 2047;
        const turn = ((facing - this.rotation + 3072) & 2047) - 1024;
        const rotationSpeed = this.options.rotationSpeed;
        const speed = turn !== 0 && rotationSpeed > 0 ? WALK_STEP / 2 : WALK_STEP;
        this.rotation = (this.rotation + Math.max(-rotationSpeed, Math.min(rotationSpeed, turn))) & 2047;
        this.x += Math.max(-speed, Math.min(speed, dx));
        this.z += Math.max(-speed, Math.min(speed, dz));
        if (this.x === x && this.z === z) this.waypoint++;
    }

    private animate(pose: Pose | undefined): void {
        if (this.pose !== pose) {
            this.pose = pose;
            this.frame = this.frameCycle = 0;
        } else if (pose?.lengths) {
            if (++this.frameCycle > (pose.lengths[this.frame] ?? 0)) {
                this.frameCycle = 1;
                this.frame = (this.frame + 1) % pose.frames;
            }
        } else if (pose) {
            this.frame = (this.frame + 1) % pose.frames;
        }
    }
}
