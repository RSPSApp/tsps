import PicoGL, { type DrawCall, type Program } from "picogl";
import type { mat4 } from "gl-matrix";
import { withSkyboxState, type SkyboxStateApp } from "../../../render/SkyboxState";
import type { WebGLOsrsRenderer } from "../../../render/WebGLOsrsRenderer";
import { HD_SKY_GLSL } from "./hdSkyShader";

const VERTEX = `#version 300 es
layout(location=0) in vec2 a_position;
out vec2 v_clip;
void main() {
    v_clip = a_position;
    gl_Position = vec4(a_position, 1.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_clip;
uniform mat4 u_projection;
uniform mat4 u_inverseView;
out vec4 fragColor;
${HD_SKY_GLSL}
void main() {
    vec2 slope = (v_clip + u_projection[2].xy) / vec2(u_projection[0].x, u_projection[1].y);
    vec3 ray = normalize(mat3(u_inverseView) * vec3(slope, -1.0));
    vec3 sky = hdSkyColor(ray, 1.0);
    fragColor = vec4(pow(max(sky, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
}`;

/** Renderer-owned full-screen sky draw. Existing geometry skyboxes live in the base renderer. */
export class HdWebGLSky {
    private program?: Program;
    private drawCall?: DrawCall;

    draw(renderer: WebGLOsrsRenderer, inverseView: mat4, uniforms: Float32Array): boolean {
        if (!renderer.quadArray) return false;
        this.program ??= renderer.app.createProgram(VERTEX, FRAGMENT);
        const drawCall = this.drawCall ??= renderer.app.createDrawCall(this.program, renderer.quadArray);
        drawCall.uniform("u_projection", renderer.osrsClient.camera.projectionMatrix)
            .uniform("u_inverseView", inverseView)
            .uniform("u_hdSky[0]", uniforms);
        withSkyboxState(renderer.app as unknown as SkyboxStateApp, () => {
            renderer.app.disable(PicoGL.BLEND);
            drawCall.draw();
        });
        return true;
    }

    dispose(): void {
        this.program?.delete();
        this.program = this.drawCall = undefined;
    }
}
