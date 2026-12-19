import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {BuilderCache} from '../cache';
import {newProject,makePart} from '../shared/project.mjs';
import {gearPreviewMesh,gearPreviewSequence} from '../shared/gear-preview.mjs';
import {assemble} from '../shared/mesh.mjs';
import {compileGearVisualScene} from '../shared/gear-visual-compile.mjs';
import {modelVertexOrder} from '../shared/model-codec.mjs';
import {animationContactSheet} from '../animation-observation.mjs';
import {newGearVisuals,newModelTrack,newParticles,sampleVisualGeometry} from '../shared/gear-visuals.mjs';
import {encodeModel} from '../shared/model-codec.mjs';
import {packPreview,unpackPreview} from '../shared/preview-transport.mjs';
import {newAnimationProject} from '../shared/animation-project.mjs';
const root=path.resolve(import.meta.dirname,'../../..');
test('compact preview transport preserves coordinates, alpha, colours and timing without rounding',()=>{
    const clip={mesh:{vertices:[[0,0,0],[1,1,1]],faces:[[0,1,0,65535]]},sampleStepMs:20,frames:[
        {duration:20,visualTime:.2,vertices:[[Math.fround(1.2345),-0,16384],[-32,16,0]],alpha:[255],colours:[65535]},
        {duration:40,vertices:[[Math.PI,16777217,-1e-10],[0,0,0]],alpha:[],colours:[]}
    ]};
    const packed=packPreview(clip);assert.equal(packed.frames[0].vertexType,'f32');assert.equal(packed.frames[1].vertexType,'f64');
    assert.deepEqual(unpackPreview(packed),clip);assert.equal(unpackPreview(clip),clip);
    assert.throws(()=>unpackPreview({...packed,mesh:{vertices:[]}}),/vertex count/);
});
test('visual fitting reuses native topology and lighting while preserving per-frame rig results',()=>{
    const require=createRequire(path.join(root,'client/package.json')),{ModelData}=require(path.join(root,'client/rs/model/ModelData'));
    const cache=new BuilderCache(root),light=ModelData.prototype.light;
    try{
        const p=newProject('fast-fitting','gear',cache.describe('item',25731,'inventory'),{definition:60889,modelBase:1100015},cache.info.name),worn=makePart(cache.describe('item',25731,'male'),'male');p.parts.push(worn);
        const track=newModelTrack(worn.id),emitter=newParticles(worn.id);emitter.capacity=2;p.visuals=newGearVisuals();p.visuals.models.push(track);p.visuals.particles.push(emitter);
        const body=cache.mannequin('male','WEAPON','dummy').mesh,scene=compileGearVisualScene([p],'male',body,{visible:true});
        let lightCalls=0;ModelData.prototype.light=function(...args){lightCalls++;return light.apply(this,args);};
        const clip=cache.animateGear([p],'male',813,body,{visible:true,durationMs:80,loop:false});
        ModelData.prototype.light=light;
        assert.equal(lightCalls,1,'fitting must not rebuild and light every sampled frame');
        const sequence=(cache as any).loader('seq').load(813),loader=(cache as any).factory.getSeqFrameLoader();
        for(const [sample,actual]of clip.frames.entries()){
            const time=sample*clip.sampleStepMs,vertices=scene.mesh.vertices.map(v=>[...v]),alpha=[...scene.mesh.alpha],colours=scene.mesh.faces.map(f=>f[3]);
            sampleVisualGeometry(vertices,alpha,colours,scene.compiled,time/1000);
            const posed={...scene.mesh,vertices,alpha,faces:scene.mesh.faces.map((f,i)=>[...f.slice(0,3),colours[i]])};
            const model=ModelData.decode(new Int8Array(encodeModel(posed))).light((cache as any).factory.getTextureLoader(),64,850,-30,-50,-30);
            let cursor=time,index=0;while(index<sequence.frameIds.length-1&&cursor>=sequence.frameLengths[index]*20){cursor-=sequence.frameLengths[index]*20;index++;}
            model.animateInterpolated(loader.load(sequence.frameIds[index]),loader.load(sequence.frameIds[index+1]),cursor/(sequence.frameLengths[index]*20),!!sequence.op14);
            assert.deepEqual(actual.vertices,Array.from({length:model.verticesCount},(_,i)=>[model.verticesX[i],model.verticesY[i],model.verticesZ[i]]));
            assert.deepEqual(actual.alpha,Array.from(model.faceAlphas??[],(v:number)=>v&255));assert.deepEqual(actual.colours,colours);
        }
    }finally{ModelData.prototype.light=light;cache.close();}
});
test('top-down gear review exposes horizontal cutting planes hidden in front views',()=>{
    const mesh={vertices:[[-12,0,-10],[12,0,-10],[0,0,12]],faces:[[0,1,2,5000]]};
    const render=view=>animationContactSheet({mesh,frames:[{vertices:mesh.vertices}],times:[0],views:[view],size:160,rig:{joints:[]},flat:true,raw:true});
    const painted=sheet=>{let count=0;for(let y=40;y<170;y++)for(let x=20;x<140;x++){const at=(y*sheet.width+x)*4;if(sheet.rgba[at]!==24||sheet.rgba[at+1]!==38||sheet.rgba[at+2]!==45)count++;}return count;};
    assert.equal(painted(render('front')),0);
    assert.ok(painted(render('top'))>500,'top must look down the Y axis and reveal the XZ plane');
});
test('gear fitting samples complete native clips and interpolates between native transform keys',()=>{
    const cache=new BuilderCache(root);try{
        const p=newProject('smooth-gear','gear',cache.describe('item',25731,'inventory'),{definition:60889,modelBase:1100015},cache.info.name);p.parts.push(makePart(cache.describe('item',25731,'male'),'male'));
        const body=cache.mannequin('male','WEAPON','dummy').mesh,scene=compileGearVisualScene([p],'male',body,{visible:false}),native=cache.sample(scene.mesh,813),clip=cache.animateGear([p],'male',813,body,{visible:false,loop:false});
        assert.equal(clip.duration,native.duration);assert.ok(clip.sampleStepMs<=40,'the complete clip must not be sparsely sampled over an artificial eight-second timeline');
        const order=modelVertexOrder(scene.mesh);let time=0,intermediate=false;
        for(const frame of native.frames){
            const inside=clip.frames.filter((_,i)=>i*clip.sampleStepMs>time&&i*clip.sampleStepMs<time+frame.duration);
            const raw=order.map(i=>frame.vertices[i]);intermediate ||=inside.some(f=>JSON.stringify(f.vertices)!==JSON.stringify(raw));time+=frame.duration;
        }
        assert.ok(intermediate,'the preview must interpolate inside native holds rather than freezing the nearest keyframe');
        const shown=cache.animateGear([p],'male',813,body,{visible:true,loop:false});assert.deepEqual(clip.frames.map(f=>f.vertices),shown.frames.map(f=>f.vertices),'hiding the player must preserve native weapon pivots');
    }finally{cache.close();}
});
test('all weapon families animate on a complete native player rig, including hidden and translucent body references',()=>{
    const cache=new BuilderCache(root);try{
        let differentPivot=false;
        for(const name of ['Saradomin sword','Dragon scimitar','Magic shortbow','Staff of air']){
            const row=cache.search('item',name).rows.find(row=>row.name.toLowerCase()===name.toLowerCase()),source=cache.describe('item',row.id,'inventory'),project=newProject('gear-preview','gear',source,{definition:60888,modelBase:1100010},cache.info.name);
            for(const gender of ['male','female']){
                const p=structuredClone(project);p.parts.push(makePart(cache.describe('item',row.id,gender),gender));const before=JSON.stringify(p),body=cache.mannequin(gender,p.settings.equipmentType,'character').mesh,visible=gearPreviewMesh(p,gender,body,{style:'character'}),hidden=gearPreviewMesh(p,gender,body,{visible:false}),dummy=gearPreviewMesh(p,gender,body,{style:'dummy'}),alone=assemble(p.parts,gender);
                assert.ok(visible.vertices.length>alone.vertices.length);assert.equal(hidden.alpha.filter(a=>a===255).length,body.faces.length);assert.equal(dummy.alpha.at(-1),153);assert.equal(gearPreviewSequence(p,'idle'),source.gameplay.standAnim);assert.ok(cache.movementChoices(String(p.animations.idle)).total,name+' native equipment movement must be selectable');
                const full=cache.animate(visible,p.animations.idle,3),invisible=cache.animate(hidden,p.animations.idle,3);assert.deepEqual(full.frames.map(f=>f.vertices),invisible.frames.map(f=>f.vertices),'hiding the body must preserve native joint pivots');
                assert.deepEqual(visible.referenceFaces,visible.faces.map((_,i)=>i>=alone.faces.length),'only the appended player faces are references');
                assert.deepEqual(full.mesh.referenceFaces,visible.referenceFaces,'native decoding preserves body identity for Paint playback');
                assert.deepEqual(unpackPreview(packPreview(full)).mesh.referenceFaces,visible.referenceFaces,'compact transport retains face identity');
                const solo=cache.animate(alone,p.animations.idle,3);differentPivot ||= full.frames.some((f,i)=>solo.frames[i].vertices.some((v,j)=>v.some((n,k)=>n!==f.vertices[j][k])));
                assert.equal(JSON.stringify(p),before,'preview body and alpha never enter the project');
            }
        }
        assert.ok(differentPivot,'the regression must detect standalone-weapon pivot differences');
    }finally{cache.close();}
});
test('authored player animation previews retain body reference faces on fitted gear meshes',()=>{
    const cache=new BuilderCache(root);try{
        const p=newProject('authored-preview','gear',cache.describe('item',25731,'inventory'),{definition:60888,modelBase:1100010},cache.info.name);
        for(const gender of ['male','female']){
            p.parts.push(makePart(cache.describe('item',25731,gender),gender));
            const actor={actorKind:'player',gender,npcId:-1},animation=newAnimationProject('reference-preview',cache.info.name,53000,actor,cache.animationEditorSource(actor,-1));
            const mesh=gearPreviewMesh(p,gender,cache.mannequin(gender,'WEAPON','character').mesh,{style:'character'}),clip=cache.animationEditorPreview(animation,2,undefined,mesh);
            assert.deepEqual(clip.mesh.referenceFaces,mesh.referenceFaces);
        }
    }finally{cache.close();}
});
