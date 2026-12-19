import { assemble, transformVertex, worldPoint, reflectPoint } from './mesh.mjs';
import { attackForRole } from './creature-attacks.mjs';
export const hasOwnMotion = p => !!p.attacks?.length ||
    Object.keys(p.motionPaths??{}).length>0 || Object.values(p.motionJoints??{}).some(layers=>layers.length) ||
    Object.keys(p.motionGrounding??{}).length>0 || Object.values(p.motionTransitions??{}).some(t=>t.blendInMs||t.blendOutMs) ||
    p.parts.some(part => {
        const m=part.motion;
        return part.equipment || p.kind==='npc' && part.mesh.vertexLinks || ['own','still'].includes(m?.mode) ||
            Object.values(m?.keys??{}).some(keys=>keys.length) ||
            p.kind==='npc' && part.visible && m && ((m.speed??1)!==1 || (m.phase??0)!==0 || (m.strength??1)!==1 ||
                Object.values(m.roleSettings??{}).some(timing=>timing.speed!==undefined || timing.phase!==undefined || timing.strength!==undefined));
    });
const subtract = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const d = Math.hypot(...v) || 1; return v.map(n => n / d); };

// Authoring helpers only use fields already accepted by validateProject. A donor
// changes the sequence on the selected part's original rig, never its geometry.
export function sourceMovements(source) {
    const f = source.fields ?? {}, g = source.gameplay ?? {}, c = source.combat ?? {};
    const sequence = value => Number.isInteger(value) && value >= 0 && value <= 65534 ? value : -1;
    return Object.fromEntries(Object.entries({ idle: f.idleSeqId ?? g.standAnim, walk: f.walkSeqId ?? g.walkAnim, run: g.runAnim,
        attack: c.anims?.attack ?? g.attackAnim, block: c.anims?.block ?? g.blockAnim, death: c.anims?.death }).map(([role, id]) => [role, sequence(id)]));
}
export function motionSequence(project, part, role) {
    if (project.kind === 'gear') return project.animations?.[role] ?? -1;
    if(part.equipment&&part.motion?.mode==='follow'){if(part.motion.sequences?.[role]>=0)return part.motion.sequences[role];const actor=project.parts.find(p=>p.id===part.equipment.actorPartId);if(!actor||actor.equipment)throw new Error('Choose a body as the native equipment motion driver.');return motionSequence(project,actor,role);}
    const attack=attackForRole(project,role);
    if(attack){const specific=part.motion?.sequences?.[role];if(specific>=0)return specific;const override=attack.parts[part.id];return override?override.sequence:motionSequence(project,part,'attack');}
    if (part.motion?.mode === 'still') return -1;
    return part.motion?.mode === 'own' ? part.motion.sequences?.[role] ?? -1 : !part.parentId ? project.animations?.[role] ?? -1 : -1;
}
export function motionCompatibility(part, source, sequence) {
    if (!(sequence >= 0)) return { usable: false, text: 'This source has no movement for this action. Choose another action or make a pose.' };
    const mesh = source?.mesh;
    if (!mesh) return { usable: false, text: 'Load this part\'s source before borrowing movement.' };
    const mapping = part.mesh.sourceVertices;
    if (mapping ? mapping.length !== part.mesh.vertices.length || mapping.some(i => !Number.isInteger(i) || !mesh.vertices[i]) : part.mesh.vertices.length !== mesh.vertices.length)
        return { usable: false, text: 'This part lost its source mapping. Re-add it in Build, or use custom poses.' };
    if (!mesh.skins?.some(n => n >= 0) && !mesh.bones?.some(row => row.length))
        return { usable: false, text: 'This source has no animation joints. Use custom poses to move this part.' };
    return { usable: true, text: 'Uses this part\'s original joints. Preview the movement before exporting.' };
}
const identityPose = () => ({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
export function motionPreset(name, duration = 600) {
    if (!['swing', 'flap', 'bob', 'recoil'].includes(name)) throw new Error('Choose a movement preset.');
    if (!Number.isFinite(duration) || duration < 80 || duration > 8000) throw new Error('A movement must last 0.08 to 8 seconds.');
    const end = Math.round(duration / 20) * 20;
    const values = name === 'swing' ? [0, -30, 70, 0] : name === 'flap' ? [0, 45, -45, 0] : name === 'bob' ? [0, -12, 0, 0] : [0, -20, 8, 0];
    return values.map((value, index) => {
        const pose = { time: index === 3 ? end : Math.round(end * [0, .3, .55][index] / 20) * 20, ...identityPose() };
        if (name === 'bob') pose.position[1] = value;
        else pose.rotation[name === 'flap' ? 2 : 0] = value;
        return pose;
    });
}
export function putPose(keys, time, pose = keyPose(keys, time)) {
    if (!Number.isFinite(time) || time < 0 || time > 8000) throw new Error('Keep poses between 0 and 8 seconds.');
    const tick = Math.round(time / 20) * 20, out = structuredClone(keys ?? []), existing = out.findIndex(key => key.time === tick);
    if (existing < 0 && out.length >= 32) throw new Error('A movement supports at most 32 poses. Remove a pose first.');
    const key = { time: tick, ...Object.fromEntries(['position', 'rotation', 'scale'].map(name => [name, [...pose[name]]])) };
    if (existing >= 0) out[existing] = key; else out.push(key);
    return out.sort((a, b) => a.time - b.time);
}
export function retimePoses(keys, duration) {
    if (!keys?.length) return [];
    if (!Number.isFinite(duration) || duration < 20 || duration > 8000) throw new Error('Choose a length between 0.02 and 8 seconds.');
    const end = Math.round(duration / 20) * 20, previousEnd = keys.at(-1).time;
    if (!previousEnd) throw new Error('Add another pose before changing the movement length.');
    const out = structuredClone(keys).map(key => ({ ...key, time: Math.round(key.time / previousEnd * end / 20) * 20 }));
    if (out.some((key, i) => i && key.time <= out[i - 1].time)) throw new Error('That length puts poses on the same frame. Use a longer movement.');
    return out;
}
export function copyRoleMotion(part, role) {
    const m = part.motion ?? {};
    return structuredClone({ source: part.source, mode: m.mode ?? 'follow', sequence: m.sequences?.[role] ?? -1,
        speed: m.speed ?? 1, phase: m.phase ?? 0, strength: m.strength ?? 1, timing:m.roleSettings?.[role],movementSource:m.movementSources?.[role],keys: m.keys?.[role] ?? [] });
}
export function pasteRoleMotion(motion, role, copied, sameSource = true) {
    if (!copied) throw new Error('Copy a movement first.');
    if (copied.mode === 'own' && copied.sequence >= 0 && !sameSource)
        throw new Error('These parts have different source rigs. Copy custom poses, or choose and preview a movement for this part.');
    const movementSources={...motion.movementSources};if(copied.movementSource&&sameSource)movementSources[role]=copied.movementSource;else delete movementSources[role];
    return { ...motion, movementSources,mode: copied.mode,...copied.timing?{roleSettings:{...motion.roleSettings,[role]:structuredClone(copied.timing)}}:{speed:copied.speed,phase:copied.phase,strength:copied.strength},
        sequences: { ...motion.sequences, [role]: copied.sequence }, keys: { ...motion.keys, [role]: structuredClone(copied.keys) } };
}
function basis(a, b, c) { const x = unit(subtract(b, a)), z = unit(cross(x, subtract(c, a))), y = cross(z, x); return [x, y, z]; }
function jointTriangles(mesh){
    const groups=new Map();mesh.vertices.forEach((_,i)=>{const label=mesh.skins?.[i];if(label>=0){if(!groups.has(label))groups.set(label,[]);groups.get(label).push(i);}});
    const triangles=new Map();
    for(const [label,ids]of groups){
        const a=ids[0],b=ids.reduce((best,i)=>Math.hypot(...subtract(mesh.vertices[i],mesh.vertices[a]))>Math.hypot(...subtract(mesh.vertices[best],mesh.vertices[a]))?i:best,a);
        let c=a,area=1e-5;for(const i of ids){const n=Math.hypot(...cross(subtract(mesh.vertices[b],mesh.vertices[a]),subtract(mesh.vertices[i],mesh.vertices[a])));if(n>area){area=n;c=i;}}
        if(c!==a)triangles.set(label,[a,b,c]);
    }return triangles;
}
function fittedJointPose(part,source,frame,triangles,anchorDelta,strength){
    const placement=part.binding.placement??{origin:part.binding.fit.position,basis:part.donorBasis},columns=placement.basis,det=dot(columns[0],cross(columns[1],columns[2]));
    if(Math.abs(det)<1e-8)throw new Error('The fitted rig transform is singular. Bind the part again.');
    const inverse=[cross(columns[1],columns[2]),cross(columns[2],columns[0]),cross(columns[0],columns[1])].map(v=>v.map(n=>n/det)),transforms=new Map();
    for(const [label,ids]of triangles){
        const rest=ids.map(i=>source.mesh.vertices[i]),posed=ids.map(i=>frame.vertices[i]),before=basis(...rest),after=basis(...posed);
        transforms.set(label,point=>add(posed[0],[0,1,2].map(a=>before.reduce((sum,axis,i)=>sum+dot(subtract(point,rest[0]),axis)*after[i][a],0))));
    }
    return part.mesh.vertices.map((v,i)=>{
        const id=part.mesh.sourceVertices[i],transform=transforms.get(source.mesh.skins?.[id]),original=source.mesh.vertices[id];
        if(!original||!frame.vertices[id])throw new Error('Restore the fitted part source mapping before animating.');
        const local=inverse.map(row=>dot(row,subtract(v,placement.origin))),moved=transform?transform(local):add(local,subtract(frame.vertices[id],original));
        const point=placement.origin.map((n,a)=>n+columns.reduce((sum,col,j)=>sum+(moved[j]-anchorDelta[j])*col[a],0));
        return v.map((n,a)=>n+(point[a]-n)*strength);
    });
}
function socket(mesh, posed, anchor) {
    let triangle = null, distance = Infinity;
    for (const f of mesh.faces) {
        const vertices = f.slice(0, 3).map(i => mesh.vertices[i]);
        if (Math.hypot(...cross(subtract(vertices[1], vertices[0]), subtract(vertices[2], vertices[0]))) < .01)
            continue;
        const centre = vertices[0].map((_, a) => vertices.reduce((n, v) => n + v[a], 0) / 3), d = Math.hypot(...subtract(centre, anchor));
        if (d < distance) {
            distance = d;
            triangle = f;
        }
    }
    if (!triangle)
        return point => point;
    const ids = triangle.slice(0, 3), rest = ids.map(i => mesh.vertices[i]), moved = ids.map(i => posed[i]), before = basis(...rest), after = basis(...moved);
    return point => { const v = subtract(point, rest[0]); return add(moved[0], [0, 1, 2].map(i => before.reduce((n, axis, a) => n + dot(v, axis) * after[a][i], 0))); };
}
export function keyPose(keys, time, interpolation = 'linear') {
    if(keys?.length&&interpolation==='smooth')return sampleMotionPath({keys,interpolation},time);
    if (!keys?.length)
        return { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    let a = keys[0], b = keys.at(-1);
    for (let i = 1; i < keys.length; i++)
        if (time <= keys[i].time) {
            a = keys[i - 1];
            b = keys[i];
            break;
        }
    const t = a === b ? 0 : Math.max(0, Math.min(1, (time - a.time) / (b.time - a.time)));
    return Object.fromEntries(['position', 'rotation', 'scale'].map(key => [key, a[key].map((n, i) => n + (b[key][i] - n) * t)]));
}
export function sampleVertexFrame(clip,time,loop=true){
    let t=loop?((time%clip.duration)+clip.duration)%clip.duration:Math.max(0,Math.min(time,clip.duration));
    for(let i=0;i<clip.frames.length;i++){
        const frame=clip.frames[i];if(t<frame.duration||i===clip.frames.length-1){
            const next=clip.frames[i+1]??(loop?clip.frames[0]:frame),alpha=Math.min(1,t/frame.duration);
            if(!alpha||next===frame)return frame;
            return {...frame,vertices:frame.vertices.map((v,j)=>v.map((n,a)=>n+(next.vertices[j][a]-n)*alpha))};
        }t-=frame.duration;
    }return clip.frames.at(-1);
}
export function npcMotionRoles(project){
    const visible=project.parts.filter(p=>p.visible&&['body','all'].includes(p.variant));
    const standard=['idle','walk','run','attack','block','death'].filter(role=>
        project.motionPaths?.[role] ||
        project.motionJoints?.[role]?.some(layer=>layer.keys.at(-1)?.time>0) ||
        visible.some(p=>p.motion?.keys?.[role]?.at(-1)?.time>0||(!p.mesh.vertexLinks&&motionSequence(project,p,role)>=0)));
    return [...standard,...(project.attacks??[]).map(a=>`attack:${a.id}`)];
}
export function sampleMotionPath(path,time){
    const keys=path.keys;if(time<=keys[0].time)return keys[0];if(time>=keys.at(-1).time)return keys.at(-1);
    const index=keys.findIndex((k,i)=>i<keys.length-1&&time>=k.time&&time<keys[i+1].time),a=keys[index],b=keys[index+1],span=b.time-a.time,t=(time-a.time)/span;
    const slope=(i,key,axis)=>{if(i===0||i===keys.length-1)return 0;const before=(keys[i][key][axis]-keys[i-1][key][axis])/(keys[i].time-keys[i-1].time),after=(keys[i+1][key][axis]-keys[i][key][axis])/(keys[i+1].time-keys[i].time);return before*after<=0?0:2*before*after/(before+after);};
    return Object.fromEntries(['position','rotation','scale'].map(key=>[key,a[key].map((v,axis)=>path.interpolation==='linear'?v+(b[key][axis]-v)*t:(2*t**3-3*t*t+1)*v+(t**3-2*t*t+t)*span*slope(index,key,axis)+(-2*t**3+3*t*t)*b[key][axis]+(t**3-t*t)*span*slope(index+1,key,axis))]));
}
function pathMotion(clip,path){
    if(!path)return clip;let time=0;
    return {...clip,frames:clip.frames.map(frame=>{const pose=sampleMotionPath(path,time);time+=frame.duration;return {...frame,vertices:frame.vertices.map(v=>transformVertex(v,{...pose,pivot:path.pivot??[0,0,0]}).map(n=>Math.round(n)||0))};})};
}
export function applyJointMotion(mesh,frame,layers,time){
    if(!layers.length)return frame;let vertices=frame.vertices.map(v=>[...v]);
    for(const layer of layers){
        const ids=mesh.vertices.flatMap((_,i)=>layer.pivotLabels.includes(mesh.skins?.[i])?[i]:[]);if(!ids.length)throw new Error('A joint overlay lost its native pivot groups.');
        const pivot=[0,1,2].map(a=>ids.reduce((n,i)=>n+vertices[i][a],0)/ids.length),pose=keyPose(layer.keys,time,layer.interpolation);
        vertices=vertices.map((v,i)=>layer.labels.includes(mesh.skins?.[i])?transformVertex(v,{...pose,pivot}):v);
    }return {...frame,vertices};
}
export function blendMotionTransitions(clip,idle,{blendInMs=0,blendOutMs=0}={}){
    if(!blendInMs&&!blendOutMs)return clip;
    if(!idle?.frames?.length)throw new Error('Configure idle movement before blending an action.');
    const ready=idle.frames[0].vertices,smooth=t=>t*t*(3-2*t),mix=(a,b,t)=>a.map((v,i)=>v.map((n,k)=>Math.round(n+(b[i][k]-n)*t)));
    let time=0;
    const frames=clip.frames.map(frame=>{const t=time;time+=frame.duration;return {...frame,vertices:blendInMs&&t<blendInMs?mix(ready,frame.vertices,smooth(t/blendInMs)):frame.vertices};});
    const end=frames.at(-1).vertices;
    for(let elapsed=20;elapsed<=blendOutMs;elapsed+=20)frames.push({duration:20,vertices:mix(end,ready,smooth(elapsed/blendOutMs))});
    const duration=frames.reduce((n,f)=>n+f.duration,0);
    if(duration>8000||ready.length*frames.length>3000000)throw new Error('Action and recovery exceed the movement budget. Shorten the action or recovery.');
    return {...clip,frames,length:frames.length,duration};
}
function groundMotion(clip,parts,ground){
    if(!ground)return clip;
    const indices=[];let offset=0;
    for(const part of parts.filter(p=>p.visible&&['body','all'].includes(p.variant))){
        let paired=false,ancestor=part;while(ancestor){paired ||=!!ancestor.pair;ancestor=parts.find(p=>p.id===ancestor.parentId);}
        const count=part.mesh.vertices.length*(paired?2:1);if(ground.parts.includes(part.id))for(let i=0;i<count;i++)indices.push(offset+i);offset+=count;
    }
    if(!indices.length)throw new Error('Choose visible parts for ground contact.');
    return {...clip,frames:clip.frames.map(frame=>{const lowest=indices.reduce((max,i)=>Math.max(max,frame.vertices[i][1]),-Infinity),shift=ground.mode==='plant'?lowest-ground.floorY:Math.max(0,lowest-ground.floorY);return {...frame,vertices:frame.vertices.map(([x,y,z])=>[x,y-shift,z])};})};
}
export function compileMotion(project, cache, role) {
    const parts = project.parts, active = parts.filter(p => p.visible && (p.variant === 'body' || p.variant === 'all')), base = assemble(parts, 'body'), sources = new Map(), clips = new Map(), entries = new Map(),joints=new Map();
    const sourceFor = part => { const key = [part.source.kind, part.source.id, part.source.variant].join('/'); if (!sources.has(key))
        sources.set(key, cache.describe(part.source.kind, part.source.id, part.source.variant)); return sources.get(key); };
    let duration = Math.max(project.motionPaths?.[role]?.keys.at(-1)?.time??0,...(project.motionJoints?.[role]??[]).map(layer=>layer.keys.at(-1)?.time??0));
    for (const part of active) {
        const driver=part.equipment&&part.motion.mode==='follow'?parts.find(p=>p.id===part.equipment.actorPartId):part;
        if(!driver||driver!==part&&(driver.source.id!==part.source.id||driver.source.kind!==part.source.kind))throw new Error('Re-equip this item on its current body rig before animating.');
        const override=attackForRole(project,role)?.parts[part.id]??attackForRole(project,role)?.parts[driver.id];
        const motion = {...driver.motion,...override,...driver.motion?.roleSettings?.[role],...part.motion?.roleSettings?.[role]}, keys = part.motion?.keys?.[role]?.length?part.motion.keys[role]:motion?.keys?.[role] ?? (attackForRole(project,role)?motion?.keys?.attack:[]) ?? [], isRoot = !part.parentId;
        const sequence = part.mesh.vertexLinks ? -1 : motionSequence(project, part, role);
        const jointLayers=(project.motionJoints?.[role]??[]).filter(layer=>layer.source.kind===part.source.kind&&layer.source.id===part.source.id&&layer.source.variant===part.source.variant);
        let source = jointLayers.length?sourceFor(part):null, clip = null;
        if (sequence >= 0) {
            source = sourceFor(part);
            if(override&&!driver.motion?.movementSources?.[role]&&!part.motion?.movementSources?.[role]){
                if(part.source.kind!=='npc')throw new Error('Borrow attack movements from an original creature part, or use poses.');
                const allowed=cache.attackChoices?.(part.source.id)?.rows;
                if(allowed && !allowed.some(row=>row.sequence===sequence))throw new Error(`Choose a named attack from ${part.name}'s original source, or use poses.`);
                const compatibility=motionCompatibility(part,source,sequence);if(!compatibility.usable)throw new Error(compatibility.text);
            }
            const key = [source.kind, source.id, source.variant, sequence].join('/');
            if (!clips.has(key))
                clips.set(key, cache.sample(source.mesh, sequence, {kind:source.kind,id:source.id}));
            clip = clips.get(key);
        }
        if (clip){
            // Native deaths often end with a very long terminal hold. The NPC
            // disappears after deathTicks; bake the actual visible lifetime.
            const sourceDuration=role==='death'?Math.min(clip.duration/(motion?.speed??1),(project.settings.deathTicks??6)*600):clip.duration/(motion?.speed??1);
            duration = Math.max(duration, Math.round(sourceDuration / 20) * 20);
        }
        duration = Math.max(duration, keys.at(-1)?.time ?? 0);
        entries.set(part.id, { part, source, clip, keys, motion,driver,jointLayers });
    }
    if (!duration)
        return null;
    if (duration > 8000)
        throw new Error('Combined movement exceeds eight seconds. Increase its speed or shorten its poses.');
    // Sample on exact 20ms client cycles. Longer movements use 40ms samples. The
    // exported per-frame durations sum to the complete timeline, without truncation.
    const step = duration > 4800 ? 40 : 20, frames = [];
    if (base.vertices.length * Math.ceil(duration / step) > 3000000)
        throw new Error('Combined animation is too large. Use fewer parts or a shorter movement.');
    for (let time = 0; time < duration; time += step) {
        const poses = new Map(), transforms = new Map(), sockets = new Map();
        for (const { part, source, clip, keys, motion,driver,jointLayers } of entries.values()) {
            const ownEquipmentPose=part.equipment&&part.motion.keys?.[role]?.length,key=keyPose(keys,time,motion?.interpolation);
            let vertices = ownEquipmentPose?part.mesh.vertices.map(v=>transformVertex(v,{...key,pivot:part.pivot})):part.mesh.vertices;
            if (clip||jointLayers.length) {
                const m = motion, frame = applyJointMotion(source.mesh,clip?sampleVertexFrame(clip, time * (m?.speed ?? 1) + (m?.phase ?? 0) * clip.duration,['idle','walk','run'].includes(role)):{vertices:source.mesh.vertices},jointLayers,time), pivot = part.donorPivot ?? [0, 0, 0], map = part.mesh.sourceVertices ?? part.mesh.vertices.map((_, i) => i);
                if (!part.mesh.sourceVertices && part.mesh.vertices.length !== source.mesh.vertices.length)
                    throw new Error(`Re-add ${part.name} from its source to restore its animation mapping.`);
                let anchor = pivot;
                if (part.parentId) {
                    let nearest = 0, d = Infinity;
                    source.mesh.vertices.forEach((v, i) => { const n = Math.hypot(...subtract(v, pivot)); if (n < d) {
                        nearest = i;
                        d = n;
                    } });
                    anchor = add(pivot, subtract(frame.vertices[nearest], source.mesh.vertices[nearest]));
                }
                if(part.binding){if(!joints.has(source))joints.set(source,jointTriangles(source.mesh));vertices=fittedJointPose({...part,mesh:{...part.mesh,vertices}},source,frame,joints.get(source),subtract(anchor,pivot),m?.strength??1);}
                else vertices = part.mesh.vertices.map((v, i) => { const id = map[i], original = source.mesh.vertices[id], moved = frame.vertices[id]; if (!original || !moved)
                    throw new Error(`Re-add ${part.name} from its source to restore its animation mapping.`); let delta = subtract(subtract(moved, original), subtract(anchor, pivot)); if (part.donorBasis)
                    delta = [0, 1, 2].map(a => delta.reduce((n, v, i) => n + v * part.donorBasis[i][a], 0)); return v.map((n, a) => n + delta[a] * (m?.strength ?? 1)); });
            }
            poses.set(part.id, vertices);
            const after=ownEquipmentPose?identityPose():key,posed = { ...part,pivot:part.equipment&&!ownEquipmentPose?driver.pivot:part.pivot, position: add(part.position, after.position), rotation: add(part.rotation, after.rotation), scale: part.scale.map((n, i) => n * after.scale[i]) };
            transforms.set(part.id, posed);
        }
        const animateWorld = (v, part) => { const posed = transforms.get(part.id) ?? part; let point = transformVertex(v, posed); const parent = parts.find(p => p.id === part.parentId); if (parent) {
            if (!sockets.has(part.id)) {
                const anchor = transformVertex(part.pivot, part);
                sockets.set(part.id, socket(parent.mesh, poses.get(parent.id) ?? parent.mesh.vertices, anchor));
            }
            point = sockets.get(part.id)(point);
            return animateWorld(point, parent);
        } return point; };
        const vertices = [];
        for (const part of active) {
            let ancestor = part, paired = false;
            while (ancestor) {
                paired ||= !!ancestor.pair;
                ancestor = parts.find(p => p.id === ancestor.parentId);
            }
            for (const twin of paired ? [false, true] : [false])
                for (const vertex of poses.get(part.id)) {
                    let point = animateWorld(vertex, part);
                    if (twin)
                        point = reflectPoint(point, parts.find(p => p.id === part.parentId), parts);
                    vertices.push(point.map(n => Math.round(n) || 0));
                }
        }
        let offset=0;
        for(const part of active){
            if(part.mesh.vertexLinks)part.mesh.vertexLinks.forEach((ref,i)=>{
                const endpoint=parts.find(p=>p.id===ref.partId);if(!active.includes(endpoint))throw new Error('Show both connected parts before previewing or exporting.');
                let point=animateWorld(poses.get(endpoint.id)[ref.vertex],endpoint);
                if(ref.twin)point=reflectPoint(point,parts.find(p=>p.id===endpoint.parentId),parts);
                vertices[offset+i]=point.map(Math.round);
            });
            let ancestor=part,paired=false;while(ancestor){paired ||=!!ancestor.pair;ancestor=parts.find(p=>p.id===ancestor.parentId);}offset+=part.mesh.vertices.length*(paired?2:1);
        }
        frames.push({ duration: Math.min(step, duration - time), vertices });
    }
    const clip={ mesh: base, frames, length: frames.length, duration, role },transition=project.motionTransitions?.[role];
    return pathMotion(groundMotion(transition?blendMotionTransitions(clip,compileMotion(project,cache,'idle'),transition):clip,parts,project.motionGrounding?.[role]),project.motionPaths?.[role]);
}
