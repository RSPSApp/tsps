import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
test('the built-in Creator starts from its source tree and serves all four tools', {timeout:30000},async()=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-creator-built-in-'));
    let child;
    let stop;
    const probe=http.createServer();await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));const port=(probe.address() as any).port;await new Promise<void>(r=>probe.close(()=>r()));
    try{
        const entry = path.join(root, 'server/plugins/tools/content-builders/ContentBuilders.plugin.js');
        const projects = path.join(temp, 'projects');
        const hooks:any = {}, custom:any = {}, module = { exports: {} as any };
        const env: Record<string, string> = {
            AGENT_MCP: '1', WT_SLOT: String(port - 3890), CONTENT_BUILDERS_PROJECTS: projects,
        };
        let log = '';
        const pluginRequire = name => name === 'node:child_process' ? { spawn: (exe, args, options) => {
            assert.equal(args[0], path.join(root, 'tools/content-builders/start.cjs'));
            child = spawn(exe, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
            child.stdout.on('data', data => log = (log + data).slice(-3000));
            child.stderr.on('data', data => log = (log + data).slice(-3000));
            return child;
        } } : require(name);
        vm.runInNewContext(fs.readFileSync(entry, 'utf8'), {
            module, Buffer, fetch, AbortSignal, require: pluginRequire, __dirname: path.dirname(entry),
            process: { execPath: process.execPath, env }, console, setTimeout, clearTimeout,
        });
        module.exports.register({onServerStartup:fn=>hooks.start=fn,onServerShutdown:fn=>hooks.stop=fn,onCustomEvent:(key,fn)=>(custom[key]??=[]).push(fn),log:()=>{}});
        stop = hooks.stop;
        const mcpTools = new Map();
        const registerMcp = () => {
            for (const register of custom['agent-mcp:register']) {
                register({ server: { registerTool: (name, config, handler) => mcpTools.set(name, handler) } });
            }
        };
        assert.equal(child,undefined,'registration only attaches hooks');
        hooks.start();
        assert.equal(child,undefined,'Agent MCP alone does not start the Creator service');
        registerMcp();
        assert.equal(mcpTools.size,0,'Creator tools require a started Creator service');
        env.CACHE_EDITOR_ENABLED = '1';
        hooks.start();
        const tabs={tools:[]};for(const contribute of custom['cache-editor:tools'])contribute(tabs);
        const url=`http://127.0.0.1:${port}`;let ready=false;
        for(let n=0;n<100;n++){try{if((await fetch(url+'/api/info')).ok){ready=true;break;}}catch{}if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,100));}
        assert.ok(ready,log);assert.deepEqual(Array.from(tabs.tools,tool=>tool.label),['NPC Creator','Gear Creator','Animation Creator','Quest Creator']);
        for (const tool of tabs.tools) {
            const address = new URL(tool.url);
            const response = await fetch(url + address.pathname + address.search);
            assert.equal(response.status, 200, tool.label);
            assert.match(response.headers.get('content-type'), /text\/html/);
        }
        assert.equal((await fetch(url + '/api/info', { headers: { Origin: 'https://example.com' } })).status, 403);
        registerMcp();
        for (const kind of ['npc', 'gear', 'animation', 'quest']) assert.ok(mcpTools.has(kind + '_edit'));
        const questGuide = await mcpTools.get('quest_guide')({ topic: 'cutscenes' });
        assert.ok(!questGuide.isError, JSON.stringify(questGuide));
        assert.match(questGuide.structuredContent.cutscenes.attachment, /automatically/);
        const gearGuide=await mcpTools.get('gear_guide')({});assert.ok(!gearGuide.isError,JSON.stringify(gearGuide));assert.ok(gearGuide.structuredContent.capabilities.some(value=>value.includes('sets')));
        assert.equal((await fetch(url+'/gear-agent')).status,200);
        const authoredGear=await mcpTools.get('gear_create')({name:'Agent blade',items:[{template:'4587'}]});assert.ok(!authoredGear.isError,JSON.stringify(authoredGear));
        const reviewGear=new URL(authoredGear.structuredContent.reviewUrl);assert.equal(reviewGear.origin,url);assert.equal(reviewGear.searchParams.get('view'),'gear');
        assert.equal(JSON.parse(authoredGear.content[0].text).reviewUrl,authoredGear.structuredContent.reviewUrl);
        const exportedGear=await mcpTools.get('gear_export')({projectId:authoredGear.structuredContent.projectId,revision:authoredGear.structuredContent.revision,format:'project'});
        assert.equal(new URL(exportedGear.structuredContent.artifact.url).origin,url);
        assert.equal((await fetch(exportedGear.structuredContent.artifact.url)).status,200);
        const checkedGear=await mcpTools.get('gear_validate')({projectId:authoredGear.structuredContent.projectId,revision:authoredGear.structuredContent.revision});assert.equal(checkedGear.structuredContent.exportReady,true,JSON.stringify(checkedGear));
        const npcGuide=await mcpTools.get('npc_guide')({});assert.ok(!npcGuide.isError,JSON.stringify(npcGuide));assert.ok(npcGuide.structuredContent.operations.includes('add_mesh'),'game MCP forwards NPC tools to the built-in service');
        assert.equal((await fetch(url+'/npc-agent')).status,200);assert.equal((await fetch(url+'/npc-agent-workspace.mjs')).status,200);
        assert.ok((await (await fetch(url+'/app.mjs')).text()).includes('addPart'));
        assert.ok((await (await fetch(url+'/library.mjs')).text()).includes('thumbnail'));
        for(const name of ['build','paint','sculpt','animate','data','gear-effects','creature-attacks','gear-set','gear-visuals'])for(const extension of ['mjs','css']) {
            const asset=await fetch(`${url}/${name}.${extension}`);assert.equal(asset.status,200,`${name} ${extension} is served`);
            assert.ok((await asset.text()).length>30);
        }
        for(const route of ['/shared/paint.mjs','/shared/sculpt.mjs','/shared/data.mjs','/api/game-data?kind=npc&id=655','/api/drop-table?id=655','/api/special-donors?q=dragon'])assert.equal((await fetch(url+route)).status,200,`Creator route ${route}`);
        const source=await(await fetch(url+'/api/source?kind=npc&id=655')).json();assert.ok(source.parts.some(p=>p.name==='Head'));
        const created=await(await fetch(url+'/api/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'npc',baseId:655,partKey:'body'})})).json();assert.ok(created.revision,JSON.stringify(created));assert.ok(fs.existsSync(path.join(projects,created.project.id+'.json')),'projects are saved in the configured directory');
        const exported=await fetch(url+'/api/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:created.project})});assert.equal(exported.status,200);readPluginZip(Buffer.from(await exported.arrayBuffer()));
        const post=async(route,input)=>{const response=await fetch(url+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});assert.equal(response.ok,true,await response.clone().text());return response.json();};
        const gear=await post('create',{kind:'gear',baseId:1163});let set=await post('gear-set',{project:gear.project,name:'Rune set'});set=await post('gear-set/item',{...set,baseId:1127});
        const loaded=await(await fetch(url+'/api/projects/'+set.project.id)).json();assert.deepEqual(loaded,set);
        const setZip=await fetch(url+'/api/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:loaded.project})});assert.equal(setZip.status,200);assert.match(readPluginZip(Buffer.from(await setZip.arrayBuffer())).source,/gear-set/);
        const quest = await post('quest-create', {});
        assert.ok(quest.revision);
        const animation = await mcpTools.get('animation_create')({ name: 'Built-in wave', actor: 'Goblin', recipe: 'wave' });
        assert.ok(animation.structuredContent?.revision, JSON.stringify(animation));
        const original = child;
        const exited = new Promise(resolve => original.once('exit', resolve)); original.kill('SIGTERM'); await exited;
        let recovered = false;
        for(let n=0;n<100;n++) { if(child!==original)try { if((await fetch(url+'/api/info')).ok) {recovered=true;break;} } catch {} await new Promise(r=>setTimeout(r,100)); }
        assert.ok(recovered, 'Creator recovers its service after the tool process exits');
        const stopped = new Promise(resolve => child.once('exit', resolve));
        hooks.stop();
        await stopped;
    }finally{
        if(child&&child.exitCode===null&&child.signalCode===null){const done=new Promise(r=>child.once('exit',r));stop();await done;}
        fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
    }
});
