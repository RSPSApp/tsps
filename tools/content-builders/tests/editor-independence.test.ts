import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import { createBuilderServer } from '../server';
import {newCutscene,newCue} from '../shared/quest.mjs';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
test('quest and animation can each create projects with the other editor disabled', {timeout:60000},async()=>{
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsps-editor-independent-'));
    try {
        for (const editor of ['animation', 'quest']) {
            const app = createBuilderServer({ root, directory: path.join(temp, editor), editors: [editor] });
            const server = app.server;
            await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
            const origin = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
            try {
            const peer=editor==='animation'?'quest':'animation';assert.equal((await fetch(origin+`/api/${peer}-projects`)).status,404);
            if(editor==='animation'){const response=await fetch(origin+'/api/animation-agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tool:'animation_create',arguments:{name:'Independent animation',actor:'Goblin',recipe:'wave'}})}),result=await response.json();assert.ok(!result.isError,JSON.stringify(result));assert.ok(result.structuredContent.revision);}
            else{const response=await fetch(origin+'/api/quest-create',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),saved=await response.json();assert.equal(response.status,201,JSON.stringify(saved));assert.ok(saved.revision);assert.equal((await fetch(origin+'/api/quest-projects/'+saved.project.id)).status,200);assert.ok((await(await fetch(origin+'/api/quest-player')).json()).mesh.vertices.length>0);assert.deepEqual(await(await fetch(origin+'/api/quest-animations')).json(),{projects:[],available:false});const movements=await(await fetch(origin+'/api/character-animations?actor=player&category=all')).json();assert.ok(movements.rows.length);const preview=await fetch(origin+'/api/quest-native-animation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:{actorKind:'player'},sequenceId:movements.rows[0].id})});assert.equal(preview.status,200,await preview.clone().text());for(const asset of ['/quest-editor','/quest-flow-editor.mjs','/shared/quest-builder.mjs'])assert.equal((await fetch(origin+asset)).status,200,asset);
                const scene=newCutscene('native-scene');scene.cues=[{...newCue('animation'),animationId:3}];saved.project.cutscenes.push(scene);const post=route=>fetch(origin+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:saved.project})});const verified=await post('quest-verify'),report=await verified.json();assert.equal(verified.status,200,JSON.stringify(report));assert.deepEqual(report.dependencies,[]);const exported=await post('quest-export');assert.equal(exported.status,200);assert.match(readPluginZip(Buffer.from(await exported.arrayBuffer())).source,/createQuestPlugin/);}
            } finally {
                await new Promise<void>(resolve => server.close(() => resolve()));
                app.cache.close();
            }
        }
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
});
