export interface WeatherFrameTargets {
    colorView: GPUTextureView;
    depthTexture: GPUTexture;
    depthView: GPUTextureView;
    width: number;
    height: number;
    clip: { x: number; y: number; width: number; height: number };
    linearColor: boolean;
    filmicExposure: number;
    now: number;
}
