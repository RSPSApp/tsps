import type { OsrsClient } from "../../game/OsrsClient";
import type { SceneLoc } from "../../game/scene/SceneGeometry";
import type { FaceColors, LocPaint } from "../../render/loc/paintedLocs";
import type { Model } from "../../rs/model/Model";
import { keyOf } from "./HiddenObjects";

function same(a: FaceColors, b: FaceColors): boolean {
    for (let corner = 0; corner < 3; corner++) {
        const one = a[corner], other = b[corner];
        for (let face = 0; face < one.length; face++) if (one[face] !== other[face]) return false;
    }
    return true;
}

type Asked = { loc: SceneLoc; form: number; own: FaceColors; colors: FaceColors; built?: LocPaint };

/**
 * The face colours of objects, for plugins to write to. The client can't see them do that, so it
 * compares those that were asked for each client tick, and has the renderer build what changed.
 */
export class PaintedObjects {
    private readonly asked = new Map<string, Asked>();
    /** What the renderer has painted. */
    private built: ReadonlyMap<string, { loc: SceneLoc; paint: LocPaint }> = new Map();
    private map: ReadonlyMap<string, LocPaint> = new Map();
    private changed = false;

    forRenderer(): ReadonlyMap<string, LocPaint> {
        return this.map;
    }

    /** The same arrays each time, until the object shows another `form` (the id it has for the player's vars). */
    colorsOf(loc: SceneLoc, form: number, { faceColors1, faceColors2, faceColors3, faceCount }: Model): FaceColors {
        const key = keyOf(loc), known = this.asked.get(key);
        if (known?.form === form && known.own[0].length === faceCount) return known.colors;
        this.forget(loc);
        const own: FaceColors = [faceColors1, faceColors2, faceColors3];
        const colors: FaceColors = [faceColors1.slice(), faceColors2.slice(), faceColors3.slice()];
        this.asked.set(key, { loc, form, own, colors });
        return colors;
    }

    forget(loc: SceneLoc): void {
        if (this.asked.delete(keyOf(loc))) this.changed = true;
    }

    clear(keep: (loc: SceneLoc) => boolean): void {
        for (const { loc } of [...this.asked.values()]) if (!keep(loc)) this.forget(loc);
    }

    /** Has the renderer build what changed since the last time. */
    apply(client: OsrsClient): void {
        for (const one of this.asked.values()) {
            const { form, own, colors } = one;
            if (same(colors, one.built?.colors ?? own)) continue;
            one.built = same(colors, own) ? undefined : { form, own, colors: [colors[0].slice(), colors[1].slice(), colors[2].slice()] };
            this.changed = true;
        }
        if (!this.changed) return;
        this.changed = false;
        const before = this.built, now = new Map<string, { loc: SceneLoc; paint: LocPaint }>();
        for (const [key, { loc, built }] of this.asked) if (built) now.set(key, { loc, paint: built });
        const differ = [...new Map([...before, ...now])].filter(([key]) => before.get(key)?.paint !== now.get(key)?.paint);
        if (!differ.length) return;
        this.built = now;
        this.map = new Map([...now].map(([key, { paint }]) => [key, paint]));
        for (const [, { loc }] of differ) client.renderer?.reloadLoc({ x: loc.tileX, y: loc.tileY }, loc.id);
    }
}
