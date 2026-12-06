import {materializeSpecial,validateEffects,newNativeSpecial} from './shared/effects.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {createHash} from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { findRoot } from './root.mjs';
import { validateProject, SLOTS } from './shared/project.mjs';
import { assemble } from './shared/mesh.mjs';
import { encodeModel,modelVertexOrder } from './shared/model-codec.mjs';
import {compileMotion,hasOwnMotion} from './shared/motion.mjs';
import { compileEffects } from './shared/effects.mjs';
import {resolveMechanics} from './shared/native-mechanics.mjs';
import { attackRole } from './shared/creature-attacks.mjs';
import { isGearSet, validateGearSet } from './shared/gear-set.mjs';
import { compileGearVisualMesh } from './shared/gear-visual-compile.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(findRoot(), 'server/package.json'));
const AdmZip = require('adm-zip');
export function compactMotionFrames(frames){
    // Retain the last pose of each hold: its duration is the transition to the
    // next pose. Merging that frame would start interpolation too early.
    const same=(a,b)=>a&&b&&a.vertices.length===b.vertices.length&&a.vertices.every((v,i)=>v.every((n,j)=>n===b.vertices[i][j]));
    const compact=[];for(let i=0;i<frames.length;i++){const frame=frames[i],previous=compact.at(-1);if(same(previous,frame)&&same(frame,frames[i+1])&&previous.duration+frame.duration<=5100)previous.duration+=frame.duration;else compact.push({...frame,duration:frame.duration});}return compact;
}
export function simplifyMotionFrames(frames,tolerance=1){
    if(!Number.isFinite(tolerance)||tolerance<0||tolerance>1)throw new Error('Motion simplification allows at most one model unit of error.');
    if(frames.length<3)return frames.map(frame=>({...frame}));
    let total=0;const times=frames.map(frame=>{const time=total;total+=frame.duration;return time;}),keep=new Set([0,frames.length-1]),pending=[[0,frames.length-1]];
    while(pending.length){const [first,last]=pending.pop();let split=-1,error=tolerance;
        for(let i=first+1;i<last;i++){const t=(times[i]-times[first])/(times[last]-times[first]);let maximum=0;for(let v=0;v<frames[i].vertices.length;v++)for(let a=0;a<3;a++)maximum=Math.max(maximum,Math.abs(frames[i].vertices[v][a]-(frames[first].vertices[v][a]+(frames[last].vertices[v][a]-frames[first].vertices[v][a])*t)));if(maximum>error+1e-9){error=maximum;split=i;}}
        if(split>=0){keep.add(split);pending.push([first,split],[split,last]);}
    }
    const ids=[...keep].sort((a,b)=>a-b),out=ids.map((id,i)=>({...frames[id],duration:(i+1<ids.length?times[ids[i+1]]:total)-times[id]}));
    return compactMotionFrames(out);
}
export function transportCheck(key, rows) {
    const size = deflateSync(Buffer.from(JSON.stringify({ gamemodeId: 'server', datasets: [{ key, rows }] }))).length;
    if (size + 8 > 65536) throw new Error(`${key} exceeds the game's packet budget. ${key.startsWith('customItems') ? 'Reduce imported image resolution or frame count for this item.' : 'Reduce model complexity or split the creation.'}`);
    return size + 8;
}
function retainedWornAnimations(project, cache) {
    const ids = new Set([...Object.values(project.animations),...(project.animationAlignments??[]).map(row=>row.sequenceId)]);
    const special = project.effects?.special;
    if (special) ids.add(special.animation);
    const donor = special?.nativeFrom ?? project.settings.specialFrom;
    if (donor >= 0 && !special?.recipe && !special?.nativeOverrides?.includes('animation')) {
        const reference = cache?.specialDonors?.(String(donor)).rows.find(row => row.id === donor);
        for (const id of reference?.animations ?? []) ids.add(id);
    }
    for (const rule of [special, ...project.effects.passives]) {
        for (const clip of rule?.visuals ?? []) if (clip.kind === 'animation' && clip.recipient !== 'target') ids.add(clip.id);
    }
    return [...ids].filter(id => Number.isInteger(id) && id >= 0).sort((a, b) => a - b);
}
function builderRuntime(filename, content, pluginName, members, includeEffects) {
    const values = {
        '/* BUILDER_CONTENT */ null': JSON.stringify(content),
        '/* BUILDER_EFFECT_RUNTIME */ null': includeEffects
            ? `(()=>{const module={exports:{}};${effectRuntimeSource()}
return module.exports;})()`
            : '/* BUILDER_EFFECT_RUNTIME */ null',
        "'BUILDER_PLUGIN_NAME'": JSON.stringify(pluginName),
        'members: false,': `members: ${members},`,
    };
    const source = fs.readFileSync(path.join(here, filename), 'utf8');
    return source.replace(/\/\* BUILDER_(?:CONTENT|EFFECT_RUNTIME) \*\/ null|'BUILDER_PLUGIN_NAME'|members: false,/g, marker => values[marker]);
}
export function compileProject(input, cache, effectContext) {
    if(isGearSet(input))return compileGearSet(input,cache);
    const p = validateProject(input), s = p.settings, models = [], views = {};
    if(p.kind==='gear'&&!assemble(p.parts,'inventory').faces.length)throw new Error('Assemble or generate the inventory view before exporting this gear.');
    for(const surface of p.visuals.textures)if(surface.enabled&&surface.source==='cache'&&cache?.hasTexture&&!cache.hasTexture(surface.sourceId))throw new Error(`${surface.name}: native texture ${surface.sourceId} is not available in this cache.`);
    if(p.kind==='gear'&&s.specialFrom>=0&&!p.effects.special&&cache.specialDonors){const reference=cache.specialDonors(String(s.specialFrom)).rows.find(row=>row.id===s.specialFrom);if(reference?.recipe){const special=newNativeSpecial(reference);if(s.specialEnergy)special.energy=s.specialEnergy;p.effects=validateEffects({...p.effects,special});s.specialFrom=-1;}}
    if(p.effects?.special?.nativeFrom!==undefined&&!p.effects.special.recipe){const reference=cache.specialDonors(String(p.effects.special.nativeFrom)).rows.find(row=>row.id===p.effects.special.nativeFrom);p.effects=validateEffects({...p.effects,special:materializeSpecial(p.effects.special,reference)});}
    if(p.effects?.special?.nativeMechanics){const special=p.effects.special,reference=cache.specialDonors(String(special.nativeFrom)).rows.find(row=>row.id===special.nativeFrom);resolveMechanics(reference?.mechanics,special.nativeMechanics);}
    for(const feature of p.effects?.special?.nativeFeatures??[]){const reference=cache.specialDonors(String(feature.source)).rows.find(row=>row.id===feature.source),group=reference?.mechanics?.find(group=>group.id===feature.mechanic);if(!group||!['handleAfterHitEffects','applySpecialFeature','getSpecialFeatureTraits'].includes(group.hook))throw new Error('This attack feature is unavailable in the native source.');feature.values=resolveMechanics(reference.mechanics,{[group.id]:feature.values})[group.id];}
    if(p.kind==='gear'&&cache?.movementChoices){
        const special=p.effects?.special,ids=new Set();
        if(special&&special.animation>=0&&(special.nativeFrom===undefined||special.recipe||special.nativeOverrides?.includes('animation')))ids.add(special.animation);
        for(const rule of [special,...p.effects.passives])for(const clip of rule?.visuals??[])if(clip.kind==='animation'&&clip.recipient!=='target')ids.add(clip.id);
        for(const id of ids)if(!cache.movementChoices(String(id),0,{actor:'player'}).rows.some(row=>row.id===id))throw new Error(`Movement ${id} is not a compatible player animation. Replace it with Browse player movements before exporting.`);
    }
    const source = `content-builder:${p.id}`, pluginName = `Builder${p.id.replace(/[^a-z0-9]/gi, '')}`;
    const variants = p.kind === 'npc' ? ['body'] : ['inventory', 'male', 'female', 'maleHead', 'femaleHead'];
    const visualModels=[];
    for (let i = 0; i < variants.length; i++) {
        const variant = variants[i], visual=p.kind==='gear'?compileGearVisualMesh(p,variant):null,mesh=visual?.mesh??assemble(p.parts, variant);
        if (!mesh.faces.length) continue;
        cache?.verify(mesh);
        const row = { id: p.ids.modelBase + i, data: Buffer.from(encodeModel(mesh)).toString('base64') };
        if(visual&&([...visual.compiled.models,...visual.compiled.particles,...visual.compiled.textures].length||visual.compiled.alignments?.length))visualModels.push({...visual.compiled,modelId:row.id,vertexCount:mesh.vertices.length,faceCount:mesh.faces.length});
        transportCheck('customModels', [row]); models.push(row); views[variant] = row.id;
    }
    const animations={...p.animations},animationRows=[],motionBudget=[],motionIdentities=new Map();
    if(hasOwnMotion(p)){
        if(p.kind!=='npc')throw new Error('Independent movements currently apply to creatures. Gear uses the player’s rig and equipment animations.');
        if(!p.ids.sequenceBase)throw new Error('Save this project to reserve its custom animation IDs.');
        if(!cache)throw new Error('The active cache is needed to compile combined movements.');
        if(p.attacks.length&&!p.ids.attackSequenceBase)throw new Error('Save this project to reserve its extra attack movements.');
        const jobs=[...['idle','walk','run','attack','block','death'].map((role,index)=>({role,id:p.ids.sequenceBase+index})),...p.attacks.map((attack,index)=>({role:attackRole(attack.id),id:p.ids.attackSequenceBase+index}))];
        for(const {role,id} of jobs){
            const clip=compileMotion(p,cache,role);if(!clip){if(role.startsWith('attack:'))throw new Error('Choose a source movement or add poses for every extra attack before exporting.');animations[role]=-1;continue;}
            const originalFrames=clip.frames.length;clip.frames=simplifyMotionFrames(clip.frames);
            const order=modelVertexOrder(clip.mesh),bytes=Buffer.alloc(order.length*clip.frames.length*6);let cursor=0;
            for(const frame of clip.frames)for(const i of order)for(const coordinate of frame.vertices[i]){if(!Number.isInteger(coordinate)||coordinate < -32768||coordinate>32767)throw new Error('An animated vertex is outside signed 16-bit model space.');bytes.writeInt16LE(coordinate,cursor);cursor+=2;}
            const delta=Buffer.from(bytes),stride=order.length*6;
            for(let at=bytes.length-2;at>=stride;at-=2)delta.writeInt16LE((bytes.readInt16LE(at)-bytes.readInt16LE(at-stride)<<16)>>16,at);
            const absoluteCompressed=deflateSync(bytes,{level:9}),deltaCompressed=deflateSync(delta,{level:9}),encoding=deltaCompressed.length<absoluteCompressed.length?'delta-i16':undefined;
            const compressed=encoding?deltaCompressed:absoluteCompressed,encoded=compressed.toString('base64');let hash=2166136261;for(const byte of compressed)hash=Math.imul(hash^byte,16777619);
            const frameLengths=clip.frames.map(frame=>frame.duration/20),loop=['idle','walk','run'].includes(role),identity=createHash('sha256').update(compressed).update(JSON.stringify({frameLengths,loop,encoding,modelId:views.body})).digest('hex'),existing=motionIdentities.get(identity);
            motionBudget.push({role,sequenceId:existing??id,sourceFrames:originalFrames,frames:clip.frames.length,maxInterpolationError:1,encoding:encoding??'absolute-i16',encodedBytes:existing?0:encoded.length,reused:existing!==undefined});
            if(existing!==undefined){animations[role]=existing;continue;}motionIdentities.set(identity,id);
            const total=Math.ceil(encoded.length/32000);if(total>48)throw new Error('Combined animation is too large for a plugin. Reduce its geometry or duration.');
            for(let part=0;part<total;part++)animationRows.push({id,modelId:views.body,vertexCount:order.length,frameLengths,loop,...encoding?{encoding}:{},part,total,hash:(hash>>>0).toString(16),data:encoded.slice(part*32000,(part+1)*32000)});
            animations[role]=id;
        }
        for(const row of animationRows)transportCheck('customSampledAnimations',[row]);
    }
    const common = { kind: p.kind, id: p.ids.definition, baseId: p.baseId, name: p.name, examine: p.examine, members: p.members, cache: p.cache, source, settings: s, animations, animationRows, animationDependencies:p.animationDependencies,drops: p.drops, models,attackMode:p.attackMode,attacks:p.attacks.map(a=>({...a,animation:animations[attackRole(a.id)]})) };
    if(p.attacks.length && animations.attack>=0)common.attacks.unshift({id:'primary',name:'Primary attack',style:s.attackType,weight:1,range:s.attackType==='MELEE'?1:10,speed:s.attackSpeed,delay:s.attackType==='MELEE'?0:2,maxHit:s.maxHit,projectileId:s.projectileId,launchGraphicId:s.launchGraphicId,animation:animations.attack,parts:{}});
    if (p.kind === 'npc') {
        common.definition = { kind: 'npc', id: p.ids.definition, baseId: p.baseId, fields: { name: p.name, desc: p.examine, modelIds: [views.body], chatheadModelIds: [], widthScale: 128, heightScale: 128, recolorFrom: [], recolorTo: [], retextureFrom: [], retextureTo: [], transforms: null, transformVarbit: -1, transformVarp: -1, size: s.size, walkRadius: s.walkRadius, combatLevel: s.combatLevel, hitpoints: s.hitpoints, attackLevel: s.stats[0], strengthLevel: s.stats[1], defenceLevel: s.stats[2], rangedLevel: s.stats[3], magicLevel: s.stats[4], idleSeqId: p.animations.idle, walkSeqId: p.animations.walk, walkBackSeqId: -1, walkLeftSeqId: -1, walkRightSeqId: -1, turnLeftSeqId: -1, turnRightSeqId: -1, runSeqId: p.animations.run, runBackSeqId: -1, runLeftSeqId: -1, runRightSeqId: -1, crawlSeqId: -1, crawlBackSeqId: -1, crawlLeftSeqId: -1, crawlRightSeqId: -1, actions: [null, s.attackable ? 'Attack' : null, null, null, null] } };
        transportCheck('customDefinitions', [common.definition]);
    } else {
        if (!['NONE', 'RING', 'ARROWS'].includes(s.equipmentType) && (!views.male || !views.female)) throw new Error('Wearable gear needs male and female views. Duplicate a suitable part into each view.');
        const objType = { name: p.name, examine: p.examine, isMembers: p.members, model: views.inventory, maleModel: views.male ?? -1, femaleModel: views.female ?? -1, maleHeadModel: views.maleHead ?? -1, femaleHeadModel: views.femaleHead ?? -1, maleModel1: -1, maleModel2: -1, femaleModel1: -1, femaleModel2: -1, maleHeadModel2: -1, femaleHeadModel2: -1, maleOffset: 0, femaleOffset: 0, manwearXOff: 0, manwearYOff: 0, manwearZOff: 0, womanwearXOff: 0, womanwearYOff: 0, womanwearZOff: 0, resizeX: 128, resizeY: 128, resizeZ: 128, recolorFrom: [], recolorTo: [], retextureFrom: [], retextureTo: [], countObj: null, countCo: null, note: -1, noteTemplate: -1, placeholder: -1, placeholderTemplate: -1, unnotedId: -1, notedId: -1, wearPos: SLOTS[s.equipmentType], stackability: s.stackable ? 1 : 0, price: s.value, isTradable: s.tradeable, inventoryActions: [null, s.equipmentType === 'NONE' ? null : s.equipmentType === 'WEAPON' || s.equipmentType === 'SHIELD' ? 'Wield' : 'Wear', null, null, 'Drop'], ...Object.fromEntries(['zoom2d', 'xan2d', 'yan2d', 'zan2d', 'offsetX2d', 'offsetY2d'].map(key => [key, s[key]])) };
        common.item = { id: p.ids.definition, baseItemId: p.baseId, objType, ...(s.specialFrom >= 0 && { specialAttack: { from: s.specialFrom, energy: s.specialEnergy } }) };
        common.item.retainWornModelForAnimations = retainedWornAnimations(p, cache);
        if(visualModels.length)common.item.visuals={version:1,models:visualModels};
        common.effects = compileEffects(p,effectContext);
        if (common.effects?.config.special) common.item.specialAttack = common.effects.config.special.energy===0 ? {from:common.effects.config.special.nativeFrom} : { energy: common.effects.config.special.energy };
        transportCheck('customItems', [common.item]);
        transportCheck('customItemsBatch', [common.item]);
    }
    const manifest = { category: '@ Ghost Plugins @', format: 1, id: `builder-${p.id}`, name: pluginName, version: '1.0.0', description: `${p.kind === 'npc' ? 'Creature' : 'Gear'}: ${p.name}. Generated by TSPS content builders.` };
    // Cache fields, combat and movement must all point at the compiled sequences.
    if(p.kind==='npc')for(const role of ['idle','walk','run'])common.definition.fields[`${role}SeqId`]=animations[role];
    const identity = { project: p.id, kind: p.kind, definition: p.ids.definition, modelBase: p.ids.modelBase,sequenceBase:p.ids.sequenceBase,attackSequenceBase:p.ids.attackSequenceBase };
    const code = `// content-builders:identity ${JSON.stringify(identity)}
`
        + builderRuntime('runtime.cjs', common, pluginName, p.members, Boolean(common.effects));
    const budget={entryBytes:Buffer.byteLength(code),entryLimit:1024*1024,modelBytes:models.reduce((n,row)=>n+Buffer.from(row.data,'base64').length,0),motions:motionBudget};
    if (budget.entryBytes > budget.entryLimit) throw Object.assign(new Error(`Plugin needs ${budget.entryBytes.toLocaleString('en')} bytes; the entry limit is 1,048,576. Inspect budget.motions to simplify the largest clips.`),{code:'PLUGIN_BUDGET_EXCEEDED',details:{budget}});
    return { manifest, code, content: common, summary: { id: p.ids.definition,budget, models: models.map(row => ({ id: row.id, bytes: Buffer.from(row.data, 'base64').length })),animations:[...new Set(animationRows.map(row=>row.id))], warnings: [...p.warnings] } };
}
export function compileGearSet(input,cache) {
    const set=validateGearSet(input),itemIds=new Map(set.items.map(item=>[item.id,item.ids.definition]));
    const compiled=set.items.map(item=>compileProject(item,cache,{itemIds,ownerId:`${set.id.slice(0,40)}-${item.ids.definition}`}));
    const materials=new Set(compiled.flatMap(result=>(result.content.item.visuals?.models??[]).flatMap(model=>model.textures.map(layer=>`${result.content.id}/${layer.id}`))));
    if(materials.size>32)throw new Error('This gear set exceeds the 32 custom texture atlas slots. Reduce surface layers or split the set.');
    const name=`BuilderSet${set.id.replace(/[^a-z0-9]/gi,'')}`,content={kind:'gear-set',name:set.name,items:compiled.map(item=>item.content)};
    const identity={project:set.id,kind:'gear-set',items:set.items.map(item=>({project:item.id,kind:'gear',...item.ids}))};
    const code = `// content-builders:identity ${JSON.stringify(identity)}
`
        + builderRuntime('runtime.gear-set.cjs', content, name, set.items.some(item => item.members), content.items.some(item => item.effects));
    if(Buffer.byteLength(code)>1024*1024)throw new Error('This gear set exceeds the 1 MB plugin limit. Reduce model complexity or remove unused model views.');
    return {manifest:{category:'@ Ghost Plugins @',format:1,id:`builder-${set.id}`,name,version:'1.0.0',description:`Gear set: ${set.name}. ${set.items.length} custom items.`},code,content,
        summary:{name:set.name,items:compiled.map((item,i)=>({name:set.items[i].name,...item.summary})),models:compiled.flatMap(item=>item.summary.models),warnings:[...new Set(set.items.flatMap(item=>item.warnings))]}};
}
export function pluginZip(compiled) {
    const zip = new AdmZip();
    zip.addFile('plugin.json', Buffer.from(JSON.stringify(compiled.manifest, null, 2)));
    zip.addFile(`${compiled.manifest.name}.plugin.js`, Buffer.from(compiled.code));
    return zip.toBuffer();
}

export function effectRuntimeSource(){return fs.readFileSync(path.join(here,'runtime.effects.cjs'),'utf8').replace("/* BUILDER_ATTACK_RUNTIME */ require('./runtime.attack.cjs')",()=>`(()=>{const module={exports:{}};${fs.readFileSync(path.join(here,'runtime.attack.cjs'),'utf8')}\nreturn module.exports;})()`);}
