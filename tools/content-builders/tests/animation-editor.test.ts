import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {BuilderCache} from '../cache';
import {createBuilderServer} from '../server';
import {compileAnimation} from '../animation-export.mjs';
import {pluginZip} from '../export.mjs';
import {newAnimationProject,validateAnimationProject,compileRigAnimation,sampleAnimation} from '../shared/animation-project.mjs';
import {SampledAnimationRegistry} from '../../../client/custom/animations/SampledAnimationRegistry';
import {CustomAnimationRegistry} from '../../../client/custom/animations/CustomAnimationRegistry';
import {RigAnimationRegistry} from '../../../client/custom/animations/RigAnimationRegistry';
import {CustomSeqFrameLoader} from '../../../client/custom/animations/CustomSeqFrameLoader';
import {loadFromPayload} from '../../../client/common/gamemode/GamemodeContentStore';
import {registerAuthoredAnimations,authoredAnimationRows} from '../../../server/src/main/typescript/elvarg/game/cache/CustomAnimations';
import {getSequenceStall,getSequenceForcedPriority} from '../../../server/src/main/typescript/elvarg/game/cache/NpcAnimationScanner';
import {ModelData} from '../../../client/rs/model/ModelData';
import {Model} from '../../../client/rs/model/Model';
import {assemble} from '../shared/mesh.mjs';
import {encodeModel} from '../shared/model-codec.mjs';
import {NpcModelLoader} from '../../../client/rs/config/npctype/NpcModelLoader';
import {PlayerModelLoader} from '../../../client/rs/config/player/PlayerModelLoader';
import {PlayerAppearance} from '../../../client/rs/config/player/PlayerAppearance';
import {newQuest,newCutscene,newCue} from '../shared/quest.mjs';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
const actor={actorKind:'player',gender:'male',npcId:-1};
function project(cache:BuilderCache,id='test-motion',sequenceId=53000,selection=actor,source=-1){return newAnimationProject(id,cache.info.name,sequenceId,selection,cache.animationEditorSource(selection,source));}
test('timeline interpolation handles hold, easing, shortest rotation and export bounds',()=>{
    const cache=new BuilderCache(root);try{
        const p=project(cache),c=p.channels.findIndex(c=>c.type===2);p.frames[0].duration=200;p.frames[0].values[c][0]=250;p.frames.push(structuredClone(p.frames[0]));p.frames[1].values[c][0]=6;p.loop=false;
        assert.equal(sampleAnimation(p,100)[c][0],256);assert.equal(sampleAnimation(p,300)[c][0],6);
        p.frames[0].easing='hold';assert.equal(sampleAnimation(p,100)[c][0],250);
        const bad=structuredClone(p);bad.frames[0].duration=21;assert.throws(()=>validateAnimationProject(bad),/20 ms/);
        bad.frames[0].duration=30000;assert.throws(()=>validateAnimationProject(bad),/30 seconds/);
        const row=compileRigAnimation(p);assert.equal(row.frameLengths.reduce((a,b)=>a+b,0),20);assert.ok(row.frames.length<=240);
    }finally{cache.close();}
});
test('classic player and creature imports reproduce native poses through game rig frames',()=>{
    const cache=new BuilderCache(root);try{
        for(const selection of [actor,{actorKind:'npc',gender:'male',npcId:655}]){
            const sourceId=selection.actorKind==='player'?422:cache.movementChoices('',0,{actor:'npc',npcId:655}).rows.find(row=>!((cache as any).loader('seq').load(row.id).isSkeletalSeq()))!.id;
            const p=project(cache,`native-${selection.actorKind}`,selection.actorKind==='player'?53000:53001,selection,sourceId),row=compileRigAnimation(p);
            loadFromPayload({gamemodeId:'animation-test',datasets:[{key:'customAnimations',rows:[row]}]});
            const factory=(cache as any).factory,loader=new CustomSeqFrameLoader(factory.getSeqFrameLoader()),seq=RigAnimationRegistry.sequence(p.sequenceId,cache.info)!;
            assert.ok(seq.frameIds.every(id=>loader.load(id)));assert.equal(SampledAnimationRegistry.get(p.sequenceId),undefined,'rig clips do not take the fixed-model sampled NPC branch');
            let time=0;for(const index of [0,Math.floor(p.frames.length/2)]){
                time=p.frames.slice(0,index).reduce((n,f)=>n+f.duration,0);const preview=cache.animationEditorPreview(p,1,time);
                // Preview source uses the same encode/decode order as the live model.
                const frame=(cache as any).factory.getSeqFrameLoader().load(((cache as any).loader('seq').base??(cache as any).loader('seq')).load(sourceId).frameIds[index]);
                const model=ModelData.decode(new Int8Array(encodeModel(cache.animationEditorMesh(selection)))).light(factory.getTextureLoader(),64,850,-30,-50,-30);model.animate(frame,undefined,false);
                assert.deepEqual(preview.frames[0].vertices,Array.from({length:model.verticesCount},(_,i)=>[model.verticesX[i],model.verticesY[i],model.verticesZ[i]]),`${selection.actorKind} frame ${index}`);
            }
            if(selection.actorKind==='npc'){
                const npc=new NpcModelLoader(factory.getNpcTypeLoader(),factory.getModelLoader(),factory.getTextureLoader(),factory.getSeqTypeLoader(),loader,factory.getSkeletalSeqLoader(),{} as any);
                assert.ok(npc.getModel(factory.getNpcTypeLoader().load(655),p.sequenceId,0));
            }else{
                const player=new PlayerModelLoader(factory.getIdkTypeLoader(),factory.getObjTypeLoader(),factory.getModelLoader(),factory.getTextureLoader());
                for(const gender of [0,1]){const appearance=new PlayerAppearance(gender,[0,0,0,0,0],[],Array(14).fill(-1)),items=Array(14).fill(-1);items[3]=4587;const staticModel=player.buildStaticModelFromEquipment(appearance,items)!;assert.ok(staticModel);const animated=Model.copyAnimated(staticModel,false,true);animated.animate(loader.load(seq.frameIds[0])!,undefined,false);assert.ok(animated.verticesCount>0);assert.notDeepEqual(Array.from(animated.verticesY),Array.from(staticModel.verticesY),'the authored pose deforms a worn player model');}
            }
        }
    }finally{CustomAnimationRegistry.clear();cache.close();}
});
test('rig registration rejects collisions and malformed replacements atomically; exported plugin is independent',()=>{
    const cache=new BuilderCache(root),source='test:animation-editor';try{
        const p=project(cache);p.priority=8;const compiled=compileAnimation(p,cache),row=compiled.content.row;readPluginZip(pluginZip(compiled));
        registerAuthoredAnimations([row],source,20000,()=>false);assert.ok(getSequenceStall(row.id).ticks>0);assert.equal(getSequenceForcedPriority(row.id),8);
        assert.throws(()=>registerAuthoredAnimations([row],'other:source',20000,()=>false),/another/);
        const invalid=structuredClone(row);invalid.frames[0][0][0]=NaN;assert.throws(()=>registerAuthoredAnimations([invalid],source,20000,()=>false),/Invalid rig/);assert.equal(authoredAnimationRows().find(r=>r.id===row.id)!.priority,8);
        const module={exports:{} as any},hooks:any={};vm.runInNewContext(compiled.code,{module});module.exports.register({core:{CacheDefinitions:{registerAuthoredAnimations:(rows,owner)=>registerAuthoredAnimations(rows,owner,20000,()=>false)},encodeContentData(){}},onServerStartup:fn=>hooks.start=fn,onServerShutdown:fn=>hooks.stop=fn});
        registerAuthoredAnimations([],source,20000,()=>false);hooks.start();assert.ok(authoredAnimationRows().some(r=>r.id===row.id));hooks.stop();assert.ok(!authoredAnimationRows().some(r=>r.id===row.id));
        CustomAnimationRegistry.register(row);assert.ok(RigAnimationRegistry.get(row.id));loadFromPayload({gamemodeId:'reset',datasets:[{key:'customAnimations',rows:[]}]});assert.equal(RigAnimationRegistry.get(row.id),undefined);
    }finally{registerAuthoredAnimations([],source,0,()=>false);CustomAnimationRegistry.clear();cache.close();}
});
test('animation HTTP workflow saves conflicts safely, reserves IDs, exports and resolves cutscene dependencies',async()=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-animation-api-')),app=createBuilderServer({root,directory:path.join(temp,'projects')});
    await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${(app.server.address() as any).port}`;
    const post=async(route,input)=>fetch(origin+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}),ok=async(route,input)=>{const r=await post(route,input),body=await r.json();assert.equal(r.status<300,true,JSON.stringify(body));return body;};
    try{
        assert.equal((await fetch(origin+'/animation-editor')).status,200);assert.equal((await fetch(origin+'/animation-editor.mjs')).status,200);
        const created=await ok('animation-create',actor),p=created.project;p.name="Cutscene $& $' $` 'ANIMATION_PLUGIN_NAME' bow";p.frames[0].values[1][1]=-30;
        const saved=await ok('animation-save',{project:p,revision:created.revision});assert.equal((await post('animation-save',{project:p,revision:created.revision})).status,409);
        const copy=await ok('animation-import',{project:p});assert.notEqual(copy.project.sequenceId,p.sequenceId);
        const npc=await ok('create',{kind:'npc',baseId:655});assert.ok(!Array.from({length:6},(_,i)=>npc.project.ids.sequenceBase+i).includes(p.sequenceId));assert.ok(!Array.from({length:6},(_,i)=>npc.project.ids.sequenceBase+i).includes(copy.project.sequenceId));
        const resolved=await ok('animation-resolve',{id:p.id});assert.equal(resolved.sequenceId,p.sequenceId);assert.match(resolved.pluginName,/^Animation/);
        const exported=await post('animation-export',{project:p});assert.equal(exported.status,200);
        assert.ok(readPluginZip(Buffer.from(await exported.arrayBuffer())).source.includes(JSON.stringify(p.name)),'authored text remains literal in the installed plugin');
        const unsaved=structuredClone(p);unsaved.name='Unsaved';assert.equal((await post('animation-export',{project:unsaved})).status,400);
        const q=newQuest('animation-quest'),scene=newCutscene('bow-scene');scene.cues.push({...newCue('animation'),animationProjectId:p.id,animationId:0});q.cutscenes.push(scene);
        const verified=await ok('quest-verify',{project:q});assert.ok(verified.dependencies.some(d=>d.sequenceId===p.sequenceId));
        const missing=await post('animation-resolve',{id:'../bad'});assert.equal(missing.status,400);
        assert.equal((await(await fetch(origin+'/api/animation-projects')).json()).projects.length,2);
        assert.equal((await(await fetch(origin+'/api/animation-projects/'+p.id)).json()).revision,saved.revision);
        const versions=await(await fetch(origin+'/api/animation-history?id='+p.id)).json();assert.ok(versions.versions.some(v=>v.revision===created.revision));const old=await(await fetch(origin+`/api/animation-version?id=${p.id}&revision=${created.revision}`)).json();assert.equal(old.project.name,'Untitled animation');
        p.equipment[3]=4587;p.assignments={idle:'self',attack:'self'};
        assert.equal((await post('animation-create-actor',{project:p,revision:saved.revision})).status,409);
        const current=await ok('animation-save',{project:p,revision:saved.revision});
        assert.equal((await post('animation-export',{project:p,revision:saved.revision})).status,409);
        const stagePreview=await ok('quest-actor-preview',{actor:{actorKind:'player',gender:'female'},animationProjectId:p.id});
        const actorOnly=await ok('quest-actor-preview',{actor:{actorKind:'player',gender:'female'}});
        assert.deepEqual(stagePreview.clip.mesh.vertices,actorOnly.mesh.vertices,'Quest animations use the staged actor mesh');
        const weapon=await ok('animation-create-actor',current);assert.equal(weapon.project.kind,'gear');assert.equal(weapon.project.animations.attack,p.sequenceId);assert.ok(weapon.project.parts.some(part=>part.variant==='female'));
        const worn=assemble(weapon.project.parts,'male');const weaponPreview=await ok('animate',{project:weapon.project,mesh:worn,sequence:p.sequenceId,samples:4});assert.ok(weaponPreview.frames.length>1);
        const visualPreview=await ok('animate-gear',{projects:[weapon.project],variant:'male',sequence:p.sequenceId,visible:true,style:'character'});assert.ok(visualPreview.frames.length>1);assert.ok((await post('export',{project:weapon.project})).ok);
        const creature=await ok('animation-create',{actorKind:'npc',gender:'male',npcId:655}),clip=creature.project;clip.name='Goblin animation set';clip.assignments={idle:'self',attack:'self'};clip.frames[0].duration=600;clip.frames.push(structuredClone(clip.frames[0]));const rotation=clip.channels.findIndex(c=>c.type===2);clip.frames[1].values[rotation][0]=24;
        await ok('animation-save',{project:clip,revision:creature.revision});const built=await ok('animation-create-actor',{project:clip}),actorProject=built.project;assert.equal(actorProject.animations.attack,clip.sequenceId);assert.ok(actorProject.animationDependencies.some(d=>d.projectId===clip.id));
        actorProject.parts[0].mesh.vertices[0][0]+=8;const mesh=assemble(actorProject.parts,'body'),preview=await ok('animate',{project:actorProject,mesh,sequence:clip.sequenceId,samples:12});assert.equal(preview.mesh.vertices.length,mesh.vertices.length);assert.equal(preview.frames.length,12);
        // Combined creature movement must resolve the same authored dependency, preserving sculpted geometry.
        actorProject.parts[0].motion.keys.attack=[{time:0,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},{time:600,position:[0,3,0],rotation:[0,0,0],scale:[1,1,1]}];
        const combined=await ok('animate-project',{project:actorProject,role:'attack'});assert.ok(combined.frames.length>1);assert.deepEqual(combined.mesh.vertices,mesh.vertices);const packageResponse=await post('export',{project:actorProject});assert.equal(packageResponse.status,200,await packageResponse.clone().text());const packageInfo=readPluginZip(Buffer.from(await packageResponse.arrayBuffer()));assert.ok(packageInfo);

    }finally{app.server.closeAllConnections();await new Promise<void>(resolve=>app.server.close(()=>resolve()));app.cache.close();fs.rmSync(temp,{recursive:true,force:true});}
});
