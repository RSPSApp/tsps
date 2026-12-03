import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {gunzipSync} from 'node:zlib';
import {authoringZip} from '../package.mjs';
import {newCutscene,newCue} from '../shared/quest.mjs';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
test('each editor starts and creates projects with the other editor API modules physically absent',{timeout:60000},async()=>{
    const parsed=readPluginZip(authoringZip()),payload=parsed.source.match(/const PAYLOAD = '([^']+)'/),files=JSON.parse(gunzipSync(Buffer.from(payload[1],'base64')).toString()),temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-editor-independent-'));
    try{for(const editor of ['animation','quest']){
        const directory=path.join(temp,editor);fs.mkdirSync(directory);
        for(const [name,text]of Object.entries(files)){
            const quest=/^(?:quest-|runtime\.quest)|^(?:public|shared)\/quest/.test(name),animation=/^(?:animation-|runtime\.animation)|^public\/animation/.test(name);
            if(editor==='animation'&&quest||editor==='quest'&&animation)continue;
            const file=path.join(directory,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,String(text));
        }
        const probe=http.createServer();await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));const port=(probe.address() as any).port;await new Promise<void>(r=>probe.close(()=>r()));
        const child=spawn(process.execPath,[path.join(root,'client/node_modules/tsx/dist/cli.mjs'),path.join(directory,'server.ts'),String(port)],{cwd:root,env:{...process.env,TSPS_ROOT:root,CONTENT_BUILDERS_EDITORS:editor,CONTENT_BUILDERS_PROJECTS:path.join(directory,'projects')},stdio:['ignore','ignore','pipe']});let log='';child.stderr.on('data',d=>log=(log+d).slice(-4000));
        try{const origin=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<160;i++){try{if((await fetch(origin+'/api/info')).ok){ready=true;break;}}catch{}if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,75));}assert.ok(ready,`${editor} standalone startup: ${log}`);
            const peer=editor==='animation'?'quest':'animation';assert.equal((await fetch(origin+`/api/${peer}-projects`)).status,404);
            if(editor==='animation'){const response=await fetch(origin+'/api/animation-agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tool:'animation_create',arguments:{name:'Independent animation',actor:'Goblin',recipe:'wave'}})}),result=await response.json();assert.ok(!result.isError,JSON.stringify(result));assert.ok(result.structuredContent.revision);}
            else{const response=await fetch(origin+'/api/quest-create',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),saved=await response.json();assert.equal(response.status,201,JSON.stringify(saved));assert.ok(saved.revision);assert.equal((await fetch(origin+'/api/quest-projects/'+saved.project.id)).status,200);assert.ok((await(await fetch(origin+'/api/quest-player')).json()).mesh.vertices.length>0);assert.deepEqual(await(await fetch(origin+'/api/quest-animations')).json(),{projects:[],available:false});const movements=await(await fetch(origin+'/api/character-animations?actor=player&category=all')).json();assert.ok(movements.rows.length);const preview=await fetch(origin+'/api/quest-native-animation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:{actorKind:'player'},sequenceId:movements.rows[0].id})});assert.equal(preview.status,200,await preview.clone().text());for(const asset of ['/quest-editor','/quest-flow-editor.mjs','/shared/quest-builder.mjs'])assert.equal((await fetch(origin+asset)).status,200,asset);
                const scene=newCutscene('native-scene');scene.cues=[{...newCue('animation'),animationId:3}];saved.project.cutscenes.push(scene);const post=route=>fetch(origin+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:saved.project})});const verified=await post('quest-verify'),report=await verified.json();assert.equal(verified.status,200,JSON.stringify(report));assert.deepEqual(report.dependencies,[]);const exported=await post('quest-export');assert.equal(exported.status,200);assert.match(readPluginZip(Buffer.from(await exported.arrayBuffer())).source,/createQuestPlugin/);}
        }finally{if(child.exitCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exited;}}
    }}finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});}
});
