import { strict as assert } from "node:assert";
import { createGL } from "../widgets/gl/gl-utils";

// GLRenderer blends straight sources into transparent storage. The browser must
// consume that storage as premultiplied when WidgetsOverlay calls drawImage.
let options: WebGLContextAttributes | undefined;
createGL({ getContext(kind: string, attrs: WebGLContextAttributes) {
    assert.equal(kind, "webgl2");
    options = attrs;
    return null;
} } as unknown as HTMLCanvasElement);
assert.equal(options?.alpha, true);
assert.equal(options?.premultipliedAlpha, true);
