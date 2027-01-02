import type { OsrsClient } from "../../game/OsrsClient";
import type { SceneLoc } from "../../game/scene/SceneGeometry";
import type { FaceColors } from "../../render/loc/paintedLocs";
import type { Model } from "../../rs/model/Model";
import { keyOf } from "./HiddenObjects";

const same = (a: FaceColors, b: FaceColors): boolean => a.every((corner, i) => corner.length === b[i].length && corner.every((color, face) => color === b[i][face]));
const copy = ([a, b, c]: FaceColors): FaceColors => [a.slice(), b.slice(), c.slice()];

type Paint = { loc: SceneLoc; own: FaceColors; colors: FaceColors; built: FaceColors };

/**
 * The face colours of objects, for plugins to write to. The client can't see them do that, so it
 * compares those that were asked for each client tick, and has the renderer build what changed.
 */
export class PaintedObjects {
    private readonly asked = new Map<string, Paint>();
    private map: ReadonlyMap<string, FaceColors> = new Map();
    private changed = false;

    forRenderer(): ReadonlyMap<string, FaceColors> {
        return this.map;
    }

    /** The same arrays each time, until the object shows another model. */
    colorsOf(loc: SceneLoc, { faceColors1, faceColors2, faceColors3, faceCount }: Model): FaceColors {
        const key = keyOf(loc), known = this.asked.get(key);
        if (known?.own[0].length === faceCount) return known.colors;
        this.forget(loc);
        const own: FaceColors = [faceColors1, faceColors2, faceColors3], colors = copy(own);
        this.asked.set(key, { loc, own, colors, built: own });
        return colors;
    }

    forget(loc: SceneLoc): void {
        const key = keyOf(loc);
        if (this.asked.delete(key) && this.map.has(key)) this.changed = true;
    }

    clear(keep: (loc: SceneLoc) => boolean): void {
        for (const { loc } of [...this.asked.values()]) if (!keep(loc)) this.forget(loc);
    }

    /** Has the renderer build what changed since the last time. */
    apply(client: OsrsClient): void {
        const repainted: SceneLoc[] = [];
        for (const paint of this.asked.values()) {
            if (same(paint.colors, paint.built)) continue;
            paint.built = copy(paint.colors);
            repainted.push(paint.loc);
        }
        if (!repainted.length && !this.changed) return;
        this.changed = false;
        this.map = new Map([...this.asked].filter(([, { own, built }]) => !same(own, built)).map(([key, { built }]) => [key, built]));
        for (const { tileX, tileY, id } of repainted) client.renderer?.reloadLoc({ x: tileX, y: tileY }, id);
    }
}
