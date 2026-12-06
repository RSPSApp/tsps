import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {findRoot} from './root.mjs';
import {animationIssues} from './shared/animation-authoring.mjs';
import {compileRigAnimation,validateAnimationProject,animationDuration} from './shared/animation-project.mjs';
import {transportCheck} from './export.mjs';
export function compileAnimation(input,cache,{resolveAssignment}={}) {
    const p=validateAnimationProject(input);
    if(p.cache!==cache.info.name)throw new Error(`This animation uses ${p.cache}. Import its project into ${cache.info.name} and check its rig before export.`);
    cache.assertAnimationRig(p);
    const row=compileRigAnimation(p);transportCheck('customAnimations',[row]);cache.animationEditorPreview(p,1);
    const native=cache.animationNativeAssets(p),preview=cache.animationRig(p),issues=p.nativeSource?[]:animationIssues(p,preview.mesh,preview.rig);
    const textures=p.textureEdits.map((e,i)=>cache.cloneAnimationTexture(p,e,i));native.files.push(...textures.flatMap(t=>t.files));native.files=[...new Map(native.files.map(file=>[file.path,file])).values()];native.report.textures=textures.map(t=>t.report);
    if(textures.length)issues.push({severity:'warning',message:'Texture and model clones are native staging assets. The motion plugin alone does not install them. Create new item definitions from the staged model references or use Gear Creator for a portable item plugin.'});
    const errors=issues.filter(i=>i.severity==='error');if(errors.length)throw new Error(errors.map(i=>i.message).join('\n'));
    const pluginName=`Animation${p.id.replace(/[^a-z0-9]/gi,'')}`,pluginId=`animation-${p.id}`,source=`animation-editor:${p.id}`;
    const assignments={},dependencies=[];
    for(const [slot,reference]of Object.entries(p.assignments)){
        if(reference==='self')assignments[slot]=p.sequenceId;
        else if(typeof reference==='number')assignments[slot]=reference;
        else {if(!resolveAssignment)throw new Error('Resolve saved animation set references before exporting this set.');const target=resolveAssignment(reference);if(target.actorKind!==p.actorKind||p.actorKind==='npc'&&target.npcId!==p.npcId)throw new Error(`The ${slot} clip uses a different actor rig.`);assignments[slot]=target.sequenceId;dependencies.push({id:target.id,name:target.name,sequenceId:target.sequenceId,pluginName:`Animation${target.id.replace(/[^a-z0-9]/gi,'')}`});}
    }
    const metadata={intent:p.intent??'',targetCache:p.cache,revision:cache.info.revision,markers:p.markers,assignments,dependencies,native:native.report};
    const runtime=fs.readFileSync(new URL('./runtime.animation.cjs',import.meta.url),'utf8')
        .replace("'ANIMATION_PLUGIN_NAME'",()=>JSON.stringify(pluginName))
        .replace('/* ANIMATION_CONTENT */ null',()=>JSON.stringify({name:p.name,row,source,metadata}));
    const code=`// content-builders:identity ${JSON.stringify({project:p.id,kind:'animation',sequenceBase:p.sequenceId,sequenceCount:1})}\n`+runtime;
    if(Buffer.byteLength(code)>1024*1024)throw new Error('Animation exceeds the 1 MB plugin limit. Reduce frames or channels.');
    const summary={id:p.id,name:p.name,sequenceId:p.sequenceId,actorKind:p.actorKind,...(p.actorKind==='npc'?{npcId:p.npcId}:{}),duration:row.frameLengths.reduce((a,b)=>a+b,0)*20,sourceDuration:animationDuration(p),pluginName,pluginId,frames:row.frameLengths.length,native:native.report,issues,dependencies,requirements:'Install this animation ZIP in Plugins, restart the world and reconnect. Requires TSPS rig animation support.'};
    return {code,content:{row,metadata},native,manifest:{format:1,id:pluginId,name:pluginName,version:'1.0.0',category:'@ Ghost Plugins @',description:`Animation: ${p.name}. Sequence ${p.sequenceId}.`},summary};
}
export function animationStagingZip(project,compiled){
    const require=createRequire(path.join(findRoot(),'server/package.json')),Zip=require('adm-zip'),zip=new Zip();
    const assets=compiled.native.files.map(file=>({path:file.path,bytes:file.data.length,sha256:createHash('sha256').update(file.data).digest('hex'),operation:file.path.startsWith('dependencies/')?'verify-existing':'add-new'}));
    const manifest={format:'ghostscape-native-animation-stage-1',name:project.name,targetCache:project.cache,revision:compiled.native.report.revision,sequenceId:project.sequenceId,originalsUnchanged:true,overwritePolicy:'Refuse collisions. Dependencies must already match these checksums. This archive never writes a cache automatically.',assets,markers:project.markers,assignments:compiled.content.metadata.assignments,dependencies:compiled.content.metadata.dependencies,validation:compiled.native.report,...(compiled.content.metadata.review?{review:compiled.content.metadata.review}:{})};
    zip.addFile('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)));zip.addFile('project.json',Buffer.from(JSON.stringify(project,null,2)));for(const file of compiled.native.files)zip.addFile(file.path,file.data);return zip.toBuffer();
}
