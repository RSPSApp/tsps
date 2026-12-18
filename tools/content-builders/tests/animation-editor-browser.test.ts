import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createBuilderServer} from '../server';
import {evaluateClassicPose,jointPosition} from '../shared/animation-rig.mjs';
const root=path.resolve(import.meta.dirname,'../../..'),chrome=process.env.BUILDER_CHROME??'/usr/bin/google-chrome';
test('Animation Editor authors player and creature clips, imports cache movement, restores drafts and exports', {skip:!fs.existsSync(chrome),timeout:90000},async()=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-animation-browser-')),app=createBuilderServer({root,directory:path.join(temp,'projects')});let child:any,socket:WebSocket;
    try{
        await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(app.server.address() as any).port}`;
        child=spawn(chrome,['--headless=new','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${path.join(temp,'chrome')}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
        const debug=await new Promise<string>((resolve,reject)=>{let log='';const timeout=setTimeout(()=>reject(new Error(log)),10000);child.stderr.on('data',d=>{log=(log+d).slice(-4000);const match=log.match(/DevTools listening on (ws:\/\/\S+)/);if(match){clearTimeout(timeout);resolve(match[1]);}});child.once('error',reject);});
        const address=new URL(debug);address.protocol='http:';address.pathname='/json/list';const tabs=await(await fetch(address)).json();socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
        await new Promise<void>((resolve,reject)=>{socket.addEventListener('open',()=>resolve(),{once:true});socket.addEventListener('error',reject,{once:true});});
        let serial=0;const pending=new Map(),errors:any[]=[];
        const call=(method,params={})=>new Promise<any>((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Browser timeout: ${method}`));},12000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
        socket.addEventListener('message',event=>{const data=JSON.parse(String(event.data));if(data.id){const p=pending.get(data.id);pending.delete(data.id);clearTimeout(p?.timer);if(data.error)p?.reject(new Error(JSON.stringify(data.error)));else p?.resolve(data.result);}else if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails);else if(data.method==='Page.javascriptDialogOpening')void call('Page.handleJavaScriptDialog',{accept:true});});
        const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
        const wait=async expression=>{for(let n=0;n<160;n++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,60));}throw new Error(`UI condition failed: ${expression}\n${await evaluate(`document.getElementById('status')?.textContent`)}\n${JSON.stringify(errors)}\n${await evaluate(`JSON.stringify({agentTools:document.querySelectorAll('#agent-tools details').length,agentStatus:document.getElementById('agent-service-status')?.textContent,toolStatus:document.getElementById('agent-tool-count')?.textContent})`)}`);};
        const click=id=>evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
        const change=(id,value)=>evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));})()`);
        const screenshot=async name=>{if(!process.env.BUILDER_SCREENSHOTS)return;fs.mkdirSync(process.env.BUILDER_SCREENSHOTS,{recursive:true});const result=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(process.env.BUILDER_SCREENSHOTS,name+'.png'),Buffer.from(result.data,'base64'));};
        await call('Runtime.enable');await call('Page.enable');await call('Emulation.setDeviceMetricsOverride',{width:1500,height:960,deviceScaleFactor:1,mobile:false});await call('Page.navigate',{url:origin+'/animation-editor'});
        await wait(`Array.from(document.querySelectorAll('#agent-tools summary')).some(e=>e.textContent==='animation_edit') && document.getElementById('agent-service-status').textContent.includes('ready')`);assert.equal(await evaluate(`document.body.classList.contains('agent-mode')`),false,'the tab opens the human editor by default');assert.equal(await evaluate(`document.getElementById('agent-home-open').hidden`),false);await click('agent-home-open');assert.equal(await evaluate(`document.body.classList.contains('agent-mode')`),true);assert.match(await evaluate(`document.getElementById('agent-example').textContent`),/animation_create/);await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});assert.ok(await evaluate(`document.documentElement.scrollWidth<=395`),'the agent workspace must fit a narrow viewport');await call('Emulation.setDeviceMetricsOverride',{width:1500,height:960,deviceScaleFactor:1,mobile:false});await click('agent-review');assert.equal(await evaluate(`document.body.classList.contains('agent-mode')`),false);
        await wait(`document.querySelectorAll('#source-results .source-card').length>0`);
        await click('start-model');
        assert.equal(await evaluate(`document.activeElement.id`),'npc-query');
        await evaluate(`document.getElementById('npc-query').value='Goblin';document.getElementById('npc-search-form').requestSubmit()`);
        await wait(`Array.from(document.querySelectorAll('#npc-results button')).some(b=>b.textContent==='Goblin')`);
        await evaluate(`Array.from(document.querySelectorAll('#npc-results button')).find(b=>b.textContent==='Goblin').click()`);
        await wait(`document.querySelectorAll('#joint-tree button').length>2 && document.getElementById('empty').hidden`);
        await change('name','Goblin wave');
        await evaluate(`Array.from(document.querySelectorAll('#joint-tree button')).find(b=>/right arm/i.test(b.textContent)).click()`);
        await evaluate(`document.getElementById('cursor').value=400;document.getElementById('cursor').dispatchEvent(new Event('input'))`);
        await click('add-frame');assert.equal(await evaluate(`document.querySelectorAll('#frames button').length`),2);
        await evaluate(`document.querySelector('[data-tool=rotate]').click()`);
        await evaluate(`(()=>{const e=document.querySelector('#joint-controls input[type=number]');e.value=65;e.dispatchEvent(new Event('change'));})()`);
        assert.equal(await evaluate(`document.querySelectorAll('#frames button').length`),2);
        await click('save');await wait(`document.getElementById('saved-state').textContent==='Saved'`);
        const projects=await(await fetch(origin+'/api/animation-projects')).json(),saved=await(await fetch(origin+'/api/animation-projects/'+projects.projects[0].id)).json();
        assert.equal(saved.project.name,'Goblin wave');assert.ok(saved.project.frames[1].values.some(v=>v.some(n=>n!==0&&n!==128)));
        const rigData=await(await fetch(origin+'/api/animation-rig',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:saved.project})})).json(),joint=rigData.rig.joints.find(j=>j.name.toLowerCase()==='right arm'),posed=evaluateClassicPose(rigData.mesh,saved.project.channels,saved.project.frames[1].values),tip=jointPosition(joint,posed,true);
        const rect=await evaluate(`(()=>{const r=document.getElementById('view').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()`),vertices=rigData.mesh.vertices,min=[0,1,2].map(a=>Math.min(...vertices.map(v=>v[a]))),max=[0,1,2].map(a=>Math.max(...vertices.map(v=>v[a]))),center=min.map((n,a)=>(n+max[a])/2),distance=Math.max(40,Math.max(...max.map((n,a)=>n-min[a]))*1.8),[x,y,z]=tip.map((n,a)=>n-center[a]),xx=x*Math.cos(.55)-z*Math.sin(.55),zz=x*Math.sin(.55)+z*Math.cos(.55),yy=y*Math.cos(.23)+zz*Math.sin(.23),depth=zz*Math.cos(.23)-y*Math.sin(.23),scale=rect.height*1.25/(distance+depth),screen={x:rect.x+rect.width/2+xx*scale,y:rect.y+rect.height/2+yy*scale};
        await evaluate(`document.querySelector('[data-tool=ik]').click()`);await call('Input.dispatchMouseEvent',{type:'mousePressed',...screen,button:'left',buttons:1,clickCount:1});
        for(let step=1;step<=4;step++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:screen.x+step*7,y:screen.y-step*9,button:'left',buttons:1});
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:screen.x+28,y:screen.y-36,button:'left',buttons:0,clickCount:1});
        await click('save');await wait(`document.getElementById('saved-state').textContent==='Saved'`);
        const dragged=await(await fetch(origin+'/api/animation-projects/'+saved.project.id)).json();assert.notDeepEqual(dragged.project.frames[1].values,saved.project.frames[1].values,'dragging a visible endpoint must change actual authored native pose values');

        await evaluate(`document.getElementById('onion').checked=true;document.getElementById('onion').dispatchEvent(new Event('input'));document.getElementById('trails').checked=true;document.getElementById('trails').dispatchEvent(new Event('input'))`);
        await screenshot('studio-goblin-wave');await click('play');await wait(`document.getElementById('play').textContent==='Pause'`);await click('play');
        await evaluate(`document.querySelector('[data-left=poses]').click()`);await change('pose-name','Greeting');await click('save-pose');assert.equal(await evaluate(`document.querySelectorAll('#pose-shelf .pose-card').length`),1);
        await evaluate(`document.querySelector('[data-right=layers]').click()`);await click('add-layer');assert.equal(await evaluate(`document.querySelectorAll('#layers .layer-card').length`),1);
        await evaluate(`document.querySelector('[data-right=production]').click()`);await click('add-marker');assert.equal(await evaluate(`document.querySelectorAll('#markers .marker-card').length`),1);
        await wait(`!!document.querySelector('[aria-label="idle animation"]')`);
        await evaluate(`for(const role of ['idle','attack']){
            const select=document.querySelector('[aria-label="'+role+' animation"]');
            select.value='self';select.dispatchEvent(new Event('change'));
        }`);
        assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('ghostscape-animation-editor-v1')).project.assignments`),{idle:'self',attack:'self'});
        await click('retime');await change('new-duration',1600);await click('apply-retime');assert.equal(await evaluate(`document.getElementById('duration').textContent`),'/ 1600 ms');
        await click('undo');assert.equal(await evaluate(`document.getElementById('duration').textContent`),'/ 1000 ms');await click('redo');
        await click('save');await wait(`document.getElementById('saved-state').textContent==='Saved'`);await click('export');await wait(`document.getElementById('export-dialog').open`);assert.match(await evaluate(`document.getElementById('export-summary').textContent`),/Native round trip passed/);await evaluate(`document.getElementById('export-dialog').close()`);
        await change('name','Unsaved wave draft');await evaluate(`window.__beforeAnimationReload=true`);await call('Page.reload');await wait(`!window.__beforeAnimationReload && document.getElementById('name')?.value==='Unsaved wave draft' && document.getElementById('saved-state').textContent==='Unsaved'`);
        await click('save');await wait(`document.getElementById('saved-state').textContent==='Saved'`);
        await change('actor-kind','player');await click('new');await wait(`/^Sequence [0-9]+ ·/.test(document.getElementById('identity').textContent) && !document.getElementById('identity').textContent.startsWith('Sequence ${saved.project.sequenceId} ·')`);
        await evaluate(`(()=>{
            const fetchRequest=window.fetch;
            window.__rigEquipment=[];
            window.fetch=(url,options)=>{
                if(url==='/api/animation-rig')window.__rigEquipment.push(JSON.parse(options.body).project.equipment[3]);
                return fetchRequest(url,options);
            };
        })()`);
        await click('equipment-open');await evaluate(`document.getElementById('equipment-query').value='4587';document.getElementById('equipment-search-form').requestSubmit()`);await wait(`document.querySelector('#equipment-results button')?.textContent==='Dragon scimitar'`);await evaluate(`document.querySelector('#equipment-results button').click()`);await wait(`document.getElementById('equipped-summary').textContent.includes('1 equipped')`);await evaluate(`document.getElementById('equipment-dialog').close()`);
        await wait(`window.__rigEquipment.at(-1)===4587`);
        await click('undo');await wait(`window.__rigEquipment.at(-1)===-1`);
        await click('redo');await wait(`window.__rigEquipment.at(-1)===4587`);
        await click('equipment-open');await evaluate(`document.getElementById('equipment-query').value='6570';document.getElementById('equipment-search-form').requestSubmit()`);await wait(`document.querySelector('#equipment-results button')?.textContent==='Fire cape'`);await evaluate(`document.querySelector('#equipment-results button').click()`);await wait(`document.getElementById('equipped-summary').textContent.includes('2 equipped')`);await evaluate(`document.getElementById('equipment-dialog').close()`);
        await click('native-textures');await wait(`document.querySelector('dialog[open] select[aria-label="Native texture"]')?.options.length>0`);
        await evaluate(`(()=>{const d=document.querySelector('dialog[open]'),direction=d.querySelector('[aria-label="Scroll direction"]'),speed=d.querySelector('[aria-label="Scroll speed"]');direction.value=3;direction.dispatchEvent(new Event('change'));speed.value=2;speed.dispatchEvent(new Event('input'));Array.from(d.querySelectorAll('button')).find(b=>b.textContent==='Keep cloned texture edit').click();})()`);assert.equal(await evaluate(`document.querySelectorAll('#texture-edits .marker-card').length`),1);
        await click('save');await wait(`document.getElementById('saved-state').textContent==='Saved'`);const textureProjects=await(await fetch(origin+'/api/animation-projects')).json(),textureProject=await(await fetch(origin+'/api/animation-projects/'+textureProjects.projects.find(p=>p.actorKind==='player').id)).json();assert.equal(textureProject.project.textureEdits[0].sourceId,40);const staged=await fetch(origin+'/api/animation-stage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:textureProject.project})});assert.equal(staged.status,200);assert.ok((await staged.arrayBuffer()).byteLength>1000);
        await evaluate(`document.querySelector('[data-left=assets]').click();document.getElementById('source-query').value='422';document.getElementById('source-search-form').requestSubmit()`);await wait(`document.querySelectorAll('#source-results .source-card').length===1`);
        await evaluate(`Array.from(document.querySelectorAll('#source-results button')).find(b=>b.textContent==='Use motion').click()`);await wait(`document.getElementById('status').textContent.includes('Movement copied')`);assert.equal(await evaluate(`document.querySelectorAll('#channels button').length`),245);
        await screenshot('studio-player-equipped');
        await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await screenshot('studio-mobile');assert.ok(await evaluate(`document.documentElement.scrollWidth<=395`));
        // The impling cache mesh includes eight unbound corner faces that show from below.
        await call('Emulation.setDeviceMetricsOverride',{width:1500,height:960,deviceScaleFactor:1,mobile:false});
        await change('actor-kind','npc');
        await evaluate(`document.getElementById('npc-query').value='Dragon impling';document.getElementById('npc-search-form').requestSubmit()`);
        await wait(`Array.from(document.querySelectorAll('#npc-results button')).some(b=>b.textContent==='Dragon impling')`);
        await evaluate(`(async()=>{
            const {Viewport}=await import('/viewport.mjs'),setItems=Viewport.prototype.setItems;
            Viewport.prototype.setItems=function(items){
                if(this.canvas.id==='view')window.implingViewport=this;
                return setItems.call(this,items);
            };
            Array.from(document.querySelectorAll('#npc-results button')).find(b=>b.textContent==='Dragon impling').click();
        })()`);
        await click('new');
        await wait(`window.implingViewport?.items.some(part=>part.id==='actor'&&part.mesh.faces.filter(f=>f[3]===38119).length===8)`);
        const underside=await evaluate(`(()=>{
            const view=window.implingViewport;
            view.pitch=1.3;view.draw(performance.now());
            const actor=view.items.find(part=>part.id==='actor');
            return view.polygons.filter(p=>p.partId==='actor').map(p=>actor.mesh.faces[p.faceId][3]);
        })()`);
        assert.ok(underside.length>0,'the creature itself still renders from below');
        assert.equal(underside.filter(colour=>colour===38119).length,0,'cache bounds corners must not appear below or above the creature');
        await evaluate(`(()=>{
            const fetchRequest=window.fetch;
            window.fetch=async(url,options)=>{
                const response=await fetchRequest(url,options);
                if(url!=='/api/animation-save')return response;
                return new Promise(resolve=>window.__finishDelayedSave=()=>{window.fetch=fetchRequest;resolve(response);});
            };
        })()`);
        await change('name','Impling draft');
        await click('save');await wait(`!!window.__finishDelayedSave`);
        await click('open');await wait(`document.getElementById('projects-dialog').open`);
        await evaluate(`Array.from(document.querySelectorAll('#projects button')).find(b=>b.textContent.startsWith('Unsaved wave draft')).click()`);
        await wait(`document.getElementById('name').value==='Unsaved wave draft'`);
        await evaluate(`window.__finishDelayedSave()`);
        await wait(`document.getElementById('status').textContent.includes('Saved Impling draft')`);
        await change('name','Goblin wave after switching');
        await click('save');await wait(`document.getElementById('status').textContent==='Saved Goblin wave after switching.'`);
        assert.equal((await (await fetch(origin+'/api/animation-projects/'+saved.project.id)).json()).project.name,'Goblin wave after switching');
        assert.deepEqual(errors,[]);
    }finally{socket?.close();if(child&&child.exitCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exited;}app.server.closeAllConnections();await new Promise<void>(r=>app.server.close(()=>r()));app.cache.close();fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});}
});
