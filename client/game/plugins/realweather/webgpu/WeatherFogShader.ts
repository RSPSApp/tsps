import { FAR_MIST_SIZE, MIST_DENSITY_CUTOFF_SCALE, MIST_DENSITY_HIGH, MIST_DENSITY_LOW, MIST_DENSITY_SCALE,
    MIST_NEAR_BLEND_END, MIST_NEAR_BLEND_START, MIST_OPACITY_SCALE } from "../WeatherMistDistance";

/** Shallow fluid field and depth-aware ground fog. World Y grows down. */
const FOG_COMMON = `
struct FogUniform {
    inverseProjection: mat4x4<f32>,
    optical: vec4<f32>, // ray steps, linear output, player x/z
    origin: vec4<f32>, // x, z, tile span, grid size
    state: vec4<f32>, // dt, time, density, height
    color: vec4<f32>, // scattering tint in scene encoding, mist coverage
    shift: vec4<f32>, // old-to-new grid offset in cells, reset, actor count
    sun: vec4<f32>, // direction in world X, up, Z space
    terrainDomain: vec4<f32>, // x, z, span, grid size of wider terrain coverage
    cameraToWorld: mat4x4<f32>,
    farRegion: vec4<f32>, // x, z, cell size, enabled
};
@group(0) @binding(0) var<uniform> fog: FogUniform;
fn hash(p: vec2<f32>) -> f32 {
    var h=fract(vec3<f32>(p.x,p.y,p.x)*0.1031);
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
}
fn noise(p: vec2<f32>) -> f32 {
    let i=floor(p); var f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2<f32>(1.0,0.0)),f.x),mix(hash(i+vec2<f32>(0.0,1.0)),hash(i+vec2<f32>(1.0,1.0)),f.x),f.y);
}
fn gridIndex(p: vec2<i32>) -> u32 { let n=i32(fog.origin.w);let q=clamp(p,vec2<i32>(0),vec2<i32>(n-1));return u32(q.y*n+q.x); }
fn seedDensity(world: vec2<f32>) -> f32 {
    // Broad banks leave natural gaps. Fine noise shapes their edges rather than making white speckles.
    let broad=noise(world*vec2<f32>(0.19,0.26));
    let lobes=noise(world*0.54);
    return smoothstep(${MIST_DENSITY_LOW},${MIST_DENSITY_HIGH},broad*0.73+lobes*0.27)*${MIST_DENSITY_SCALE};
}
`;

export const FOG_COMPUTE = FOG_COMMON + `
@group(0) @binding(1) var<storage,read> fieldIn: array<vec4<f32>>;
@group(0) @binding(2) var<storage,read_write> fieldOut: array<vec4<f32>>;
@group(0) @binding(3) var<storage,read> pressureIn: array<f32>;
@group(0) @binding(4) var<storage,read_write> pressureOut: array<f32>;
@group(0) @binding(5) var terrain: texture_2d<f32>;
@group(0) @binding(6) var<storage,read> coordinatesIn: array<vec4<f32>>;
@group(0) @binding(7) var<storage,read_write> coordinatesOut: array<vec4<f32>>;
@group(0) @binding(8) var<storage,read> bodies: array<vec4<f32>>;
@group(0) @binding(9) var<storage,read_write> openness: array<f32>;

@compute @workgroup_size(8,8) fn obstacles(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy>=vec2<u32>(u32(fog.origin.w)))) { return; }
    let p=vec2<i32>(id.xy);
    let cell=fog.origin.z/fog.origin.w;
    let world=fog.origin.xy+(vec2<f32>(p)+0.5)*cell;
    let q=vec2<i32>(floor((world-fog.terrainDomain.xy)/fog.terrainDomain.z*fog.terrainDomain.w));
    let surface=textureLoad(terrain,q,0);
    openness[gridIndex(p)]=select(0.0,1.0-smoothstep(0.15,0.74,surface.b),surface.g>0.0);
}
fn openCell(p: vec2<i32>) -> f32 {
    if (any(p<vec2<i32>(1)) || any(p>vec2<i32>(i32(fog.origin.w)-2))) { return 0.0; }
    return openness[gridIndex(p)];
}
fn field(p: vec2<i32>) -> vec4<f32> { return fieldIn[gridIndex(p)]; }
fn sampleField(p: vec2<f32>) -> vec4<f32> {
    let q=vec2<i32>(floor(p)); let f=fract(p);
    return mix(mix(field(q),field(q+vec2<i32>(1,0)),f.x),mix(field(q+vec2<i32>(0,1)),field(q+vec2<i32>(1,1)),f.x),f.y);
}
fn sampleCoordinates(p: vec2<f32>) -> vec4<f32> {
    let q=vec2<i32>(floor(p));let f=fract(p);
    return mix(mix(coordinatesIn[gridIndex(q)],coordinatesIn[gridIndex(q+vec2<i32>(1,0))],f.x),
        mix(coordinatesIn[gridIndex(q+vec2<i32>(0,1))],coordinatesIn[gridIndex(q+vec2<i32>(1,1))],f.x),f.y);
}
fn boundaryVelocity(p: vec2<i32>, velocity: vec2<f32>) -> vec2<f32> {
    let tx=openCell(p+vec2<i32>(select(-1,1,velocity.x>=0.0),0));
    let tz=openCell(p+vec2<i32>(0,select(-1,1,velocity.y>=0.0)));
    return velocity*vec2<f32>(tx,tz)*openCell(p);
}
@compute @workgroup_size(8,8) fn recenter(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy>=vec2<u32>(u32(fog.origin.w)))) { return; }
    let p=vec2<i32>(id.xy); let old=p+vec2<i32>(round(fog.shift.xy));
    let world=fog.origin.xy+(vec2<f32>(id.xy)+0.5)*(fog.origin.z/fog.origin.w);
    var state=vec4<f32>(0.0,0.0,seedDensity(world),0.0);
    if (fog.shift.z<0.5 && all(old>=vec2<i32>(0)) && all(old<vec2<i32>(i32(fog.origin.w)))) { state=field(old); }
    state.w=0.0;
    fieldOut[gridIndex(p)]=state*openCell(p);
    var coordinates=vec4<f32>(world*0.62,0.0,0.0);
    if (fog.shift.z<0.5 && all(old>=vec2<i32>(0)) && all(old<vec2<i32>(i32(fog.origin.w)))) { coordinates=coordinatesIn[gridIndex(old)]; }
    coordinatesOut[gridIndex(p)]=coordinates;
}
@compute @workgroup_size(8,8) fn advect(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy>=vec2<u32>(u32(fog.origin.w)))) { return; }
    let p=vec2<i32>(id.xy); let previous=field(p);
    let cell=fog.origin.z/fog.origin.w; let world=fog.origin.xy+(vec2<f32>(id.xy)+0.5)*cell;
    let trace=vec2<f32>(p)+boundaryVelocity(p,-previous.xy)*fog.state.x/cell;
    let advected=sampleField(trace);
    // Advect the cloud detail with the density. With no actor doing work, drag brings the
    // velocity to zero and the disturbed bank gradually returns to its world-space profile.
    let coordinates=sampleCoordinates(trace);
    coordinatesOut[gridIndex(p)]=vec4<f32>(
        mix(coordinates.xy,world*0.62,1.0-exp(-fog.state.x*0.66)),coordinates.zw);
    var force=vec2<f32>(0.0);
    var clearing=0.0;
    var shoulderDensity=0.0;
    for (var i=0u;i<25u;i++) {
        if (f32(i)>=fog.shift.w) { break; }
        let body=bodies[i];let delta=world-body.xy;
        if (dot(delta,delta)>6.25) { continue; }
        let speed=length(body.zw);
        if (speed<0.01) { continue; }
        let heading=body.zw/speed;
        let side=vec2<f32>(-heading.y,heading.x);
        let along=dot(delta,heading);
        let across=dot(delta,side);
        let actorGrid=(body.xy-fog.origin.xy)/cell-0.5;
        if (openCell(vec2<i32>(round(actorGrid)))<0.02) { continue; }

        // A moving core pushes fog ahead and sheds two opposite vortices. The density
        // removed from this core feeds the curl shoulders at the same world-space scale.
        let left=across+0.72;let right=across-0.72;let trail=along+0.40;
        let leftFalloff=exp(-1.25*(trail*trail+left*left));
        let rightFalloff=exp(-1.25*(trail*trail+right*right));
        let tangential=10.2*(left*leftFalloff-right*rightFalloff);
        let transverse=10.2*trail*(rightFalloff-leftFalloff);
        let push=7.0*exp(-2.1*along*along-2.45*across*across);
        force+=(heading*(push+tangential)+side*transverse)*min(1.3,speed/2.6);
        let center=along+speed*fog.state.x*0.45;
        let core=max(0.0,1.0-center*center*0.92-across*across*2.6);
        clearing+=speed*core*core*5.45;
        let shoulderWidth=abs(across)-0.94;
        let shoulderAlong=along+0.12;
        let shoulder=max(0.0,1.0-shoulderAlong*shoulderAlong*1.17-shoulderWidth*shoulderWidth*6.7);
        if (shoulder>0.0) {
            shoulderDensity+=sampleField(actorGrid).z*shoulder*shoulder*speed*3.1;
        }
    }
    var velocity=advected.xy*exp(-fog.state.x*0.88)+force*fog.state.x;
    velocity=clamp(velocity,vec2<f32>(-3.4),vec2<f32>(3.4));
    var density=mix(advected.z,seedDensity(world),1.0-exp(-fog.state.x*0.52));
    density=density*exp(-min(clearing,25.0)*fog.state.x)+shoulderDensity*fog.state.x;
    fieldOut[gridIndex(p)]=vec4<f32>(boundaryVelocity(p,velocity),clamp(density,0.0,2.25)*openCell(p),0.0);
}
fn curlAt(p: vec2<i32>) -> f32 {
    let cell=fog.origin.z/fog.origin.w;
    return (field(p+vec2<i32>(1,0)).y-field(p-vec2<i32>(1,0)).y
        -field(p+vec2<i32>(0,1)).x+field(p-vec2<i32>(0,1)).x)*0.5/cell;
}
@compute @workgroup_size(8,8) fn vorticity(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy>=vec2<u32>(u32(fog.origin.w)))) { return; }
    let p=vec2<i32>(id.xy);let state=field(p);let spin=curlAt(p);
    let gradient=vec2<f32>(abs(curlAt(p+vec2<i32>(1,0)))-abs(curlAt(p-vec2<i32>(1,0))),
        abs(curlAt(p+vec2<i32>(0,1)))-abs(curlAt(p-vec2<i32>(0,1))));
    let direction=gradient/max(length(gradient),0.0001);
    // Recover curls lost to semi-Lagrangian interpolation without introducing new vortices
    // at rest. The force is local, bounded, and projected in the following passes.
    let confinement=vec2<f32>(direction.y,-direction.x)*spin*(fog.origin.z/fog.origin.w)*1.18;
    let velocity=clamp(state.xy+confinement*fog.state.x,vec2<f32>(-3.4),vec2<f32>(3.4));
    fieldOut[gridIndex(p)]=vec4<f32>(boundaryVelocity(p,velocity),state.z,spin);
    coordinatesOut[gridIndex(p)]=coordinatesIn[gridIndex(p)];
}
@compute @workgroup_size(8,8) fn divergence(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy>=vec2<u32>(u32(fog.origin.w)))) { return; }
    let p=vec2<i32>(id.xy); let state=field(p); let cell=fog.origin.z/fog.origin.w;
    // This pass reads the advected AND forced velocities. Projecting the previous frame's
    // divergence cannot remove compression introduced by the current movement impulse.
    let r=field(p+vec2<i32>(1,0)).x*openCell(p+vec2<i32>(1,0));
    let l=field(p-vec2<i32>(1,0)).x*openCell(p-vec2<i32>(1,0));
    let t=field(p+vec2<i32>(0,1)).y*openCell(p+vec2<i32>(0,1));
    let b=field(p-vec2<i32>(0,1)).y*openCell(p-vec2<i32>(0,1));
    fieldOut[gridIndex(p)]=vec4<f32>(state.xyz,(r-l+t-b)*0.5*cell*openCell(p));
    coordinatesOut[gridIndex(p)]=coordinatesIn[gridIndex(p)];
}
fn pressureNeighbour(p: vec2<i32>, centre: f32) -> f32 {
    return mix(centre,pressureIn[gridIndex(p)],openCell(p));
}
@compute @workgroup_size(8,8) fn pressure(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy>=vec2<u32>(u32(fog.origin.w)))) { return; }
    let p=vec2<i32>(id.xy); let i=gridIndex(p); let centre=pressureIn[i];
    let neighbours=pressureNeighbour(p+vec2<i32>(1,0),centre)+pressureNeighbour(p-vec2<i32>(1,0),centre)
        +pressureNeighbour(p+vec2<i32>(0,1),centre)+pressureNeighbour(p-vec2<i32>(0,1),centre);
    pressureOut[i]=(neighbours-fieldIn[i].w)*0.25*openCell(p);
}
@compute @workgroup_size(8,8) fn project(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy>=vec2<u32>(u32(fog.origin.w)))) { return; }
    let p=vec2<i32>(id.xy); let i=gridIndex(p); let state=fieldIn[i]; let centre=pressureIn[i];
    let gradient=vec2<f32>(pressureNeighbour(p+vec2<i32>(1,0),centre)-pressureNeighbour(p-vec2<i32>(1,0),centre),
        pressureNeighbour(p+vec2<i32>(0,1),centre)-pressureNeighbour(p-vec2<i32>(0,1),centre))*0.5/(fog.origin.z/fog.origin.w);
    fieldOut[i]=vec4<f32>(boundaryVelocity(p,state.xy-gradient),state.z*openCell(p),curlAt(p));
    // Interpolate central gradients when lighting the volume. Derivatives of a bilinear
    // density patch jump at cell edges and made a visible square lighting grid.
    let densityGradient=vec2<f32>(field(p+vec2<i32>(1,0)).z-field(p-vec2<i32>(1,0)).z,
        field(p+vec2<i32>(0,1)).z-field(p-vec2<i32>(0,1)).z)*0.5/(fog.origin.z/fog.origin.w);
    coordinatesOut[i]=vec4<f32>(coordinatesIn[i].xy,densityGradient);
}
`;

export const FOG_RENDER = FOG_COMMON + `
@group(0) @binding(1) var<storage,read> fluid: array<vec4<f32>>;
@group(0) @binding(2) var terrain: texture_2d<f32>;
@group(0) @binding(3) var depth: texture_depth_2d;
@group(0) @binding(4) var<storage,read> flowCoordinates: array<vec4<f32>>;
@group(0) @binding(5) var farTerrain: texture_2d<f32>;
fn flowUvAt(p: vec2<f32>) -> vec4<f32> {
    let q=vec2<i32>(floor(p));let f=fract(p);
    return mix(mix(flowCoordinates[gridIndex(q)],flowCoordinates[gridIndex(q+vec2<i32>(1,0))],f.x),
        mix(flowCoordinates[gridIndex(q+vec2<i32>(0,1))],flowCoordinates[gridIndex(q+vec2<i32>(1,1))],f.x),f.y);
}
fn fluidAt(p: vec2<f32>) -> vec4<f32> {
    let q=vec2<i32>(floor(p));let f=fract(p);
    let a=fluid[gridIndex(q)];let b=fluid[gridIndex(q+vec2<i32>(1,0))];
    let c=fluid[gridIndex(q+vec2<i32>(0,1))];let d=fluid[gridIndex(q+vec2<i32>(1,1))];
    return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
fn volumeNoise(p: vec3<f32>) -> f32 {
    let level=floor(p.y);let f=fract(p.y);let blend=f*f*(3.0-2.0*f);
    return mix(noise(p.xz+level*vec2<f32>(17.1,9.2)),noise(p.xz+(level+1.0)*vec2<f32>(17.1,9.2)),blend);
}
fn terrainTexel(p: vec2<i32>) -> vec3<f32> {
    let raw=textureLoad(terrain,p,0).rgb;
    let visibility=select(0.0,smoothstep(0.0,3.0,fog.state.y-(raw.g-1.0)),raw.g>0.0);
    return vec3<f32>(raw.r*visibility,visibility,raw.b*visibility);
}
fn terrainAt(p: vec2<f32>) -> vec3<f32> {
    let q=vec2<i32>(floor(p));let f=fract(p);
    let ground=mix(mix(terrainTexel(q),terrainTexel(q+vec2<i32>(1,0)),f.x),
        mix(terrainTexel(q+vec2<i32>(0,1)),terrainTexel(q+vec2<i32>(1,1)),f.x),f.y);
    return vec3<f32>(ground.r/max(ground.g,0.0001),ground.g,ground.b/max(ground.g,0.0001));
}
fn verticalDensity(height: f32, top: f32) -> f32 {
    return smoothstep(-0.06,0.06,height)*(1.0-smoothstep(top*0.2,top,height));
}
// Match the WebGL density cutoff for both interactive and far mist.
fn mistCoverageDensity(density: f32) -> f32 {
    let cutoff = (1.0 - fog.color.w) * ${MIST_DENSITY_CUTOFF_SCALE};
    return max(0.0, density - cutoff) * ${MIST_DENSITY_SCALE} / (${MIST_DENSITY_SCALE} - cutoff);
}

fn mistNearWeight(xz: vec2<f32>) -> f32 {
    return 1.0 - smoothstep(${MIST_NEAR_BLEND_START}.0, ${MIST_NEAR_BLEND_END}.0, length(xz - fog.optical.zw));
}
fn farTerrainTexel(p: vec2<i32>) -> vec2<f32> {
    let raw = textureLoad(farTerrain, p, 0).rg;
    let coverage = select(0.0, smoothstep(0.0, 2.0, fog.state.y - (raw.y - 1.0)), raw.y > 0.0);
    return vec2<f32>(raw.x * coverage, coverage);
}
fn farGroundMist(hit: vec3<f32>, ray: vec3<f32>, distance: f32) -> f32 {
    let share = 1.0 - mistNearWeight(hit.xz);
    let grid = (hit.xz - fog.farRegion.xy) / fog.farRegion.z - 0.5;
    let margin = min(grid, vec2<f32>(${FAR_MIST_SIZE - 1}.0) - grid);
    let edge = smoothstep(0.0, 2.0, min(margin.x, margin.y));
    if (share <= 0.0 || edge <= 0.0) { return 0.0; }
    let cell = vec2<i32>(grid);
    let f = fract(grid);
    let ground = mix(mix(farTerrainTexel(cell), farTerrainTexel(cell + vec2<i32>(1, 0)), f.x),
        mix(farTerrainTexel(cell + vec2<i32>(0, 1)), farTerrainTexel(cell + vec2<i32>(1, 1)), f.x), f.y);
    if (ground.y <= 0.001) { return 0.0; }

    // Approximate a shallow path through the bank at the rendered surface.
    let altitude = ground.x / ground.y - hit.y;
    let tolerance = min(0.85, 0.12 + fog.farRegion.z * 0.08);
    if (altitude < -tolerance || altitude > fog.state.w * 1.5 + tolerance) { return 0.0; }
    let density = mistCoverageDensity(seedDensity(hit.xz));
    let top = fog.state.w * (0.55 + density * 0.63);
    let layer = smoothstep(-tolerance, -tolerance * 0.20, altitude)
        * (1.0 - smoothstep(top * 0.22, top + tolerance * 0.35, altitude));
    let path = min(3.8, top * 0.55 / max(0.14, abs(ray.y)));
    let mass = layer * path * density * share * edge * smoothstep(0.02, 0.92, ground.y);
    return (1.0 - exp(-mass * fog.state.z * 3.35)) * mix(0.70, 0.83, smoothstep(3.0, 21.0, distance));
}
fn dropletPhase(cosTheta: f32) -> f32 {
    // Henyey-Greenstein, relative to isotropic scattering. Modest anisotropy leaves
    // readable banks in ordinary views and a gentle silver lining toward the light.
    let g=0.28;
    return (1.0-g*g)/pow(1.0+g*g-2.0*g*cosTheta,1.5);
}
@vertex fn vs_fog(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
    let positions=array<vec2<f32>,3>(vec2<f32>(-1.0,-1.0),vec2<f32>(3.0,-1.0),vec2<f32>(-1.0,3.0));
    return vec4<f32>(positions[i],0.0,1.0);
}
@fragment fn fs_fog(@builtin(position) pixel: vec4<f32>) -> @location(0) vec4<f32> {
    let size = vec2<f32>(textureDimensions(depth));
    let uv = pixel.xy / size;
    let depthValue = textureLoad(depth, vec2<i32>(pixel.xy), 0);
    let clip = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let hitPoint = fog.inverseProjection * vec4<f32>(clip, depthValue * 2.0 - 1.0, 1.0);
    // Rays originate on the near plane so orthographic and perspective views use the same path.
    let nearPoint = fog.inverseProjection * vec4<f32>(clip, -1.0, 1.0);
    let rotation = mat3x3<f32>(fog.cameraToWorld[0].xyz, fog.cameraToWorld[1].xyz, fog.cameraToWorld[2].xyz);
    let origin = fog.cameraToWorld[3].xyz + rotation * (nearPoint.xyz / nearPoint.w);
    let ray = rotation * (hitPoint.xyz / hitPoint.w - nearPoint.xyz / nearPoint.w);
    let rayDistance = length(ray);
    let extended = fog.farRegion.w > 0.5;
    let distance = select(min(rayDistance, 80.0), rayDistance, extended);
    if (distance < 0.001 || fog.state.z < 0.001) { return vec4<f32>(0.0); }

    let direction = ray / rayDistance;
    let hit = origin + ray;
    let sky = depthValue >= 0.9999994;
    // Keep the short march next to visible geometry. In an orthographic view the near
    // plane can be thousands of tiles ahead of the terrain.
    let marchEnd = select(hit, origin + direction * distance, sky);
    let flashColor = vec3<f32>(0.21, 0.30, 0.46) * fog.sun.w;
    let flash = select(flashColor, pow(flashColor, vec3<f32>(2.2)), fog.optical.y > 0.5);
    let farColor = fog.color.rgb * 0.90 + flash;
    let opacityScale = ${MIST_OPACITY_SCALE} * fog.color.w;
    var farOpacity = 0.0;
    if (extended && !sky) {
        farOpacity = farGroundMist(hit, direction, distance);
    }
    let steps = fog.optical.x;
    // Concentrate samples near shallow ground fog. Deterministic integration avoids screen grain.
    let reach = clamp(fog.state.w * 5.0 / max(abs(direction.y), 0.12), 3.0, 16.0);
    if (extended && length(hit.xz - fog.optical.zw) > ${MIST_NEAR_BLEND_END}.0 + reach) {
        return vec4<f32>(farColor, farOpacity * opacityScale);
    }
    let phase = dropletPhase(dot(vec3<f32>(direction.x, -direction.y, direction.z), fog.sun.xyz));
    let rayStart = max(0.0, distance - reach);
    let stepLength = (distance - rayStart) / steps;
    let halfStep = abs(direction.y) * stepLength * 0.288675;
    var transmittance = 1.0;
    var scattering = vec3<f32>(0.0);
    for (var i = 0u; i < 24u; i++) {
        if (f32(i) >= steps) { break; }
        let travel = rayStart + (f32(i) + 0.5) * stepLength;
        let sample = marchEnd - direction * (distance - travel);
        // Wider terrain coverage continues procedural banks beyond the local fluid window.
        let nearWeight = select(1.0, mistNearWeight(sample.xz), extended);
        if (nearWeight <= 0.0) { continue; }
        let terrainGrid = (sample.xz - fog.terrainDomain.xy) / fog.terrainDomain.z * fog.terrainDomain.w - 0.5;
        if (any(terrainGrid < vec2<f32>(1.0)) || any(terrainGrid > vec2<f32>(fog.terrainDomain.w - 3.0))) { continue; }
        let ground = terrainAt(terrainGrid);
        let height = ground.r - sample.y;
        if (ground.g <= 0.0 || height < -0.06 - halfStep || height > fog.state.w * 1.7 + halfStep) { continue; }

        let grid = (sample.xz - fog.origin.xy) / fog.origin.z * fog.origin.w - 0.5;
        let radius = length((grid + 0.5 - fog.origin.w * 0.5) / (fog.origin.w * 0.5));
        let localBlend = 1.0 - smoothstep(0.5, 0.92, radius);
        var field = vec4<f32>(0.0, 0.0, seedDensity(sample.xz), 0.0);
        var coordinates = vec4<f32>(sample.xz*0.62, 0.0, 0.0);
        if (localBlend > 0.0 && all(grid >= vec2<f32>(1.0)) && all(grid <= vec2<f32>(fog.origin.w - 3.0))) {
            field = mix(field, fluidAt(grid), localBlend);
            coordinates = mix(coordinates, flowUvAt(grid), localBlend);
        }
        let fieldDensity = mistCoverageDensity(field.z);
        if (fieldDensity <= 0.0) { continue; }
        let shear = vec2<f32>(-field.y, field.x) * height * 0.44;
        let drift = coordinates.xy + shear;
        let lobes = volumeNoise(vec3<f32>(drift.x, height / max(fog.state.w, 0.1) * 1.7 + field.w * 0.08, drift.y));
        let spin = min(1.0, abs(field.w)*0.21);
        let wisps = noise(drift*2.30+lobes*0.91+vec2<f32>(-height*2.18,height*1.62));
        let billow = smoothstep(0.17,0.82,mix(lobes,wisps,0.32));
        let top = fog.state.w * (0.34 + min(fieldDensity, 1.8) * 0.50 + billow * 0.40 + spin * 0.10);
        let vertical = (verticalDensity(height - halfStep, top) + verticalDensity(height + halfStep, top)) * 0.5;
        if (vertical <= 0.0) { continue; }
        let cloud = mix(0.53,1.31,billow);
        let terrainRadius = length((terrainGrid + 0.5 - fog.terrainDomain.w * 0.5) / (fog.terrainDomain.w * 0.5));
        let edge = nearWeight * (1.0 - smoothstep(0.7, 0.98, terrainRadius));
        let shelter = smoothstep(0.0, 0.9, ground.g);
        // As fog approaches the first opaque surface, roll the density off over a short
        // distance. Thin rims, walls and steps get a soft contact instead of a clipped band.
        let contact = smoothstep(0.03, 0.64, distance - travel);
        let open = 1.0-ground.b*(1.0-smoothstep(top*0.36,top,height));
        let density = fieldDensity * vertical * cloud * edge * shelter * contact * open * 3.35;
        let sampleAlpha = 1.0 - exp(-density * stepLength * fog.state.z);
        let normal = normalize(vec3<f32>(-coordinates.z * 0.9, 1.0, -coordinates.w * 0.9));
        let rim = max(dot(normal, fog.sun.xyz), 0.0);
        let lighting = 0.86 + min(0.14, max(0.0,height)/max(0.1,top)*0.16) + min(0.06,phase*0.035+rim*0.03) + spin*0.05;
        scattering += transmittance * sampleAlpha * (fog.color.rgb * lighting + flash);
        transmittance *= 1.0 - sampleAlpha;
        if (transmittance < 0.04) { break; }
    }
    let opacity = 1.0-transmittance;
    let limit = mix(0.70,0.83,smoothstep(3.0,21.0,distance));
    let behind = (1.0 - opacity * limit) * farOpacity;
    let combined = opacity * limit + behind;
    return vec4<f32>((scattering * limit + farColor * behind) / max(combined, 0.0001), combined * opacityScale);
}
`;
