import {createRequire} from 'node:module';
import path from 'node:path';
import {findRoot} from './root.mjs';
import contract from './animation-mcp.cjs';
const require=createRequire(path.join(findRoot(),'server/package.json'));
const {McpServer}=require('@modelcontextprotocol/sdk/server/mcp.js');
const {StreamableHTTPServerTransport}=require('@modelcontextprotocol/sdk/server/streamableHttp.js');
export async function handleAnimationMcp(req,res,agent){
    const server=new McpServer({name:'ghostscape-animation-studio',version:'1.0.0'},{instructions:'Agent-first OSRS animation authoring. Start with animation_guide. Use atomic revisioned animation_edit plans, inspect animation_preview images, validate native parity and export the reviewed revision. The web editor is an optional review client.'});
    contract.registerAnimationTools(server,(name,args)=>agent.call(name,args),args=>agent.readArtifact(args));
    const port=req.socket.localPort,transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableDnsRebindingProtection:true,allowedHosts:[`127.0.0.1:${port}`,`localhost:${port}`]});
    res.on('close',()=>{void Promise.allSettled([transport.close(),server.close()]);});
    await server.connect(transport);await transport.handleRequest(req,res);
}
