import type { AABB, Model } from "@runelite/api/Model";
import { flattenedHeight } from "../../game/scene/ActorFlatten";
import type { FaceColors } from "../../render/loc/paintedLocs";
import type { Model as EngineModel } from "../../rs/model/Model";

/** The box is at least this wide, to half its size. */
const MIN_EXTREME = 32;
/** What the game makes the box of something it only tests by its box wider by. */
const BOX_MARGIN = 8;

/** An actor's colours, for its model: others share the client's, so what a plugin writes mustn't get there. */
export function copiedColors({ faceColors1, faceColors2, faceColors3 }: EngineModel): () => FaceColors {
    let colors: FaceColors | undefined;
    return () => colors ??= [faceColors1.slice(), faceColors2.slice(), faceColors3.slice()];
}

/** One of the engine's models as plugins see it. */
export class ModelImpl implements Model {
    private heights?: ArrayLike<number>;

    constructor(
        private readonly model: EngineModel,
        private readonly boxed = false,
        /** Drawn flat, under a boat. */
        private readonly flat = false,
        /** The face colours to give plugins, when those aren't the model's own. */
        private readonly paint?: () => FaceColors,
    ) {}

    /** What the renderer draws of a plugin's model. */
    static engineModel(model: Model): EngineModel | undefined {
        return model instanceof ModelImpl ? model.model : undefined;
    }

    getModel(): Model {
        return this;
    }

    getVerticesCount(): number {
        return this.model.verticesCount;
    }

    getVerticesX(): ArrayLike<number> {
        return this.model.verticesX;
    }

    getVerticesY(): ArrayLike<number> {
        return this.heights ??= this.flat ? Float32Array.from(this.model.verticesY, flattenedHeight) : this.model.verticesY;
    }

    getVerticesZ(): ArrayLike<number> {
        return this.model.verticesZ;
    }

    getFaceCount(): number {
        return this.model.faceCount;
    }

    getFaceIndices1(): ArrayLike<number> {
        return this.model.indices1;
    }

    getFaceIndices2(): ArrayLike<number> {
        return this.model.indices2;
    }

    getFaceIndices3(): ArrayLike<number> {
        return this.model.indices3;
    }

    getFaceColors1(): Int32Array {
        return this.paint?.()[0] ?? this.model.faceColors1;
    }

    getFaceColors2(): Int32Array {
        return this.paint?.()[1] ?? this.model.faceColors2;
    }

    getFaceColors3(): Int32Array {
        return this.paint?.()[2] ?? this.model.faceColors3;
    }

    getFaceTransparencies(): ArrayLike<number> | null {
        return this.model.faceAlphas ?? null;
    }

    getAABB(orientation: number): AABB {
        const angle = orientation * Math.PI / 1024, sin = Math.sin(angle), cos = Math.cos(angle);
        const xs = this.getVerticesX(), ys = this.getVerticesY(), zs = this.getVerticesZ();
        // From the middle of the model, which always lies in the box.
        const low = [0, 0, 0], high = [0, 0, 0];
        for (let i = 0; i < this.getVerticesCount(); i++) {
            const at = [Math.floor(xs[i] * cos + zs[i] * sin), Math.trunc(ys[i]), Math.floor(zs[i] * cos - xs[i] * sin)];
            for (let axis = 0; axis < 3; axis++) {
                low[axis] = Math.min(low[axis], at[axis]);
                high[axis] = Math.max(high[axis], at[axis]);
            }
        }
        const centre = low.map((from, axis) => Math.trunc((high[axis] + from) / 2));
        const extreme = low.map((from, axis) => {
            const half = Math.trunc((high[axis] - from + 1) / 2);
            return axis === 1 ? half : Math.max(MIN_EXTREME, half) + (this.boxed ? BOX_MARGIN : 0);
        });
        return {
            getCenterX: () => centre[0], getCenterY: () => centre[1], getCenterZ: () => centre[2],
            getExtremeX: () => extreme[0], getExtremeY: () => extreme[1], getExtremeZ: () => extreme[2],
        };
    }

    useBoundingBox(): boolean {
        return this.boxed;
    }
}
