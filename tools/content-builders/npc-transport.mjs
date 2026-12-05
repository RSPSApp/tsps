import {createRequire} from 'node:module';
import path from 'node:path';
import {findRoot} from './root.mjs';
import npcContract from './npc-mcp.cjs';
import gearContract from './gear-mcp.cjs';
const require=createRequire(path.join(findRoot(),'server/package.json'));
const {McpServer}=require('@modelcontextprotocol/sdk/server/mcp.js');
const {StreamableHTTPServerTransport}=require('@modelcontextprotocol/sdk/server/streamableHttp.js');
export async function handleCreatorMcp(req,res,{npc,animation,gear,quest,gameMcp}){
 const guides=[npc&&'npc_guide',gear&&'gear_guide',quest&&'quest_guide',animation&&'animation_guide'].filter(Boolean);
 const instructions=[
  `Start with the appropriate Creator guide (${guides.join(', ')}).`,
  'Use saved revisions for edits, review previews and validate before exporting.',
  `For Map Creator, connect to the worktree’s game MCP at ${gameMcp} and start with map_guide. It requires a running game server with Agent MCP enabled.`,
 ].join(' ');
 const server=new McpServer({name:'ghostscape-creators',version:'1.0.0'},{instructions});
 if(npc)npcContract.registerNpcTools(server,(name,args)=>npc.call(name,args),args=>npc.readArtifact(args));
 if(gear)gearContract.registerGearTools(server,(name,args)=>gear.call(name,args),args=>gear.readArtifact(args));
 if(quest)(await import('./quest-mcp.cjs')).default.registerQuestTools(server,(name,args)=>quest.call(name,args),args=>quest.readArtifact(args));
 if(animation)(await import('./animation-mcp.cjs')).default.registerAnimationTools(server,(name,args)=>animation.call(name,args),args=>animation.readArtifact(args));
 const port=req.socket.localPort,transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,maxRequestBodySize:24*1024*1024,enableDnsRebindingProtection:true,allowedHosts:[`127.0.0.1:${port}`,`localhost:${port}`]});
 res.on('close',()=>{void server.close().catch(error=>console.warn('[creator-mcp] close failed',error));});
 await server.connect(transport);await transport.handleRequest(req,res);
}
