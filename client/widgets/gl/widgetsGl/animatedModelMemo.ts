import type { GLRenderer } from "../renderer";

/** A widget's last drawn animated model: what it was drawn with, and the picture. */
export type AnimatedModel = {
    key: string;
    tex: NonNullable<ReturnType<GLRenderer["getTexture"]>>;
    offsetX: number;
    offsetY: number;
    w: number;
    h: number;
};

/**
 * The picture for `key`, when this widget or any other last drew exactly that: the snow overlay
 * (interface 167) is ten columns of the same two models, animated in step.
 */
export function currentAnimatedModel(
    glr: Pick<GLRenderer, "getTexture">,
    memo: ReadonlyMap<number, AnimatedModel>,
    uid: number,
    key: string,
): AnimatedModel | null {
    const own = memo.get(uid);
    if (own?.key === key && glr.getTexture(`wm:dyn:${uid}`) === own.tex) return own;
    for (const [owner, drawn] of memo) {
        if (drawn.key === key && glr.getTexture(`wm:dyn:${owner}`) === drawn.tex) return drawn;
    }
    return null;
}
