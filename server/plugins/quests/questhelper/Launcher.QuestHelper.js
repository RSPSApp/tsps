"use strict";
// Starts the Quest Helper bridge beside the server when nobody configured one, so a plain
// `yarn start` has a working panel once the bridge is built (`yarn bridge:setup`). The token is
// made here and lives only in this process and the child's environment.
//
// It stays out of the way when QUEST_HELPER_TOKEN or QUEST_HELPER_URL is set (`yarn bridge`, a
// container, the Play launcher) or QUEST_HELPER_AUTOSTART=0.
const fs=require('node:fs');
const net=require('node:net');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {findJavaHome,javaExecutable}=require('./Java.QuestHelper');

const ROOT=path.resolve(__dirname,'../../../..');
const INSTALL=path.join('tools','quest-helper-bridge','build','install','offline-quest-helper-bridge');
const SETUP_HINT='Run `yarn bridge:setup` once (needs JDK 21), then restart the server.';
// A browser-hosted world runs in a WebContainer, which can't run Java; it needs a shared bridge.
const BROWSER_HOST_HINT="this browser-hosted world was given no shared Quest Helper bridge (QUEST_HELPER_URL and QUEST_HELPER_TOKEN), and a browser can't run one itself. Using the bundled guides.";

function freeLoopbackPort(){
  return new Promise((resolve,reject)=>{
    const server=net.createServer();
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port));});
  });
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Settings for a bridge shared by many worlds. The server's own bridge is private to it.
const SHARED_SETTINGS=['QUEST_HELPER_BIND','QUEST_HELPER_SHARED','QUEST_HELPER_ALLOWED_ORIGINS','QUEST_HELPER_RATE_PER_MIN',
  'QUEST_HELPER_TRUST_PROXY','QUEST_HELPER_THREADS','QUEST_HELPER_MAX_SESSIONS_PER_CALLER','QUEST_HELPER_SESSION_IDLE_MS'];
const MAX_SESSIONS=100_000; // the most the bridge accepts (BridgeServer.java); it won't start on any other value
/** The bridge child's environment: the server's, without shared-bridge settings, on loopback. */
function bridgeEnv(env,javaHome,token,port){
  const child={...env};
  for(const key of SHARED_SETTINGS)delete child[key];
  const sessions=Number(child.QUEST_HELPER_MAX_SESSIONS);
  if(!Number.isInteger(sessions)||sessions<1||sessions>MAX_SESSIONS)delete child.QUEST_HELPER_MAX_SESSIONS;
  else child.QUEST_HELPER_MAX_SESSIONS=String(sessions);
  return {...child,JAVA_HOME:javaHome,QUEST_HELPER_TOKEN:token,QUEST_HELPER_PORT:String(port),QUEST_HELPER_BIND:'127.0.0.1',QUEST_HELPER_EXIT_WITH_PARENT:'1'};
}

// Without a limit Java takes up to a quarter of the machine's memory. This is enough for the 128 sessions a bridge holds by default.
const HEAP_MB=768;
const JAVA_OPTION_VARIABLES=['JAVA_TOOL_OPTIONS','JDK_JAVA_OPTIONS','_JAVA_OPTIONS'];
/** The bridge's heap limit as a Java argument; none when the admin's own Java options set one. */
function heapArguments(env){
  const asked=Number(env.QUEST_HELPER_HEAP_MB),chosen=Number.isInteger(asked)&&asked>0;
  // A command-line limit would win over all of these but _JAVA_OPTIONS.
  if(!chosen&&JAVA_OPTION_VARIABLES.some(name=>/-Xmx|MaxRAMPercentage|MaxHeapSize/.test(env[name]??'')))return [];
  return [`-Xmx${chosen?asked:HEAP_MB}m`];
}

class QuestHelperLauncher {
  constructor({env=process.env,root=ROOT,spawnImpl=spawn,fetchImpl=globalThis.fetch,exists=fs.existsSync,findJava=findJavaHome,freePort=freeLoopbackPort,log=console.log,attempts=120,interval=500}={}) {
    Object.assign(this,{env,root,spawnImpl,fetchImpl,exists,findJava,freePort,log,attempts,interval});
    /** off → external | browser-host | not-built | no-java | starting → ready | failed; stopped after shutdown. */
    this.state='off';
    this.ready=Promise.resolve(false);
    this.killOnExit=()=>this.child?.kill();
  }
  /** True when this launcher, not an admin, owns the bridge. */
  enabled(){return !this.env.QUEST_HELPER_TOKEN&&!this.env.QUEST_HELPER_URL&&this.env.QUEST_HELPER_AUTOSTART!=='0';}
  useBundled(){
    return ['browser-host','not-built','no-java'].includes(this.state)
      || (this.state==='external'&&!this.env.QUEST_HELPER_TOKEN&&!this.env.QUEST_HELPER_URL);
  }
  /** What the server should tell an admin when a player can't use the helper. */
  adminHint(){
    if(this.state==='browser-host')return BROWSER_HOST_HINT;
    if(this.state==='not-built')return `the bridge is not built. ${SETUP_HINT}`;
    if(this.state==='no-java')return 'no JDK 21 was found. Install one, or set QUEST_HELPER_JAVA_HOME, then restart the server.';
    if(this.state==='failed')return 'the bridge the server started has stopped; see the [quest-helper] lines in the server log, then restart the server.';
    return `set QUEST_HELPER_TOKEN for the server and \`yarn bridge\`, or unset it and let the server start the bridge itself. ${SETUP_HINT}`;
  }
  start(){
    // A cancelled server shutdown stops the bridge but keeps serving players: start it again.
    if(this.state==='stopped')this.state='off';
    if(this.state!=='off')return this.ready;
    // A browser-hosted world can only use a bridge somewhere else, so without a URL it has none.
    if(this.env.BROWSER_HOST==='1'&&!this.env.QUEST_HELPER_URL){
      this.state='browser-host';
      this.log(`[quest-helper] The full in-game Quest Helper is off: ${BROWSER_HOST_HINT}`);
      return this.ready;
    }
    if(!this.enabled()){this.state='external';return this.ready;}
    const install=path.join(this.root,INSTALL);
    if(!this.exists(path.join(install,'lib'))){
      this.state='not-built';
      this.log(`[quest-helper] Using bundled guides because the bridge is not built. ${SETUP_HINT}`);
      return this.ready;
    }
    const javaHome=this.findJava({env:this.env});
    if(!javaHome){
      this.state='no-java';
      this.log('[quest-helper] Using bundled guides because no JDK 21 was found. Install one or set QUEST_HELPER_JAVA_HOME.');
      return this.ready;
    }
    this.state='starting';
    this.token=crypto.randomBytes(32).toString('hex');
    this.ready=this.launch(install,javaHome);
    return this.ready;
  }
  async launch(install,javaHome){
    try{this.port=await this.freePort();}catch(error){return this.fail(`could not get a free port (${error.message})`);}
    if(this.state!=='starting')return false;
    let child;
    try{child=this.spawnImpl(path.join(javaHome,'bin',javaExecutable()),
      [...heapArguments(this.env),'-Djava.awt.headless=true','-XX:+EnableDynamicAgentLoading','-cp',path.join(install,'lib','*'),'local.questbridge.BridgeServer',String(this.port)],
      // stdin stays an open pipe: the bridge exits when it closes, so a killed server leaves no JVM.
      {cwd:install,windowsHide:true,stdio:['pipe','pipe','pipe'],
       env:bridgeEnv(this.env,javaHome,this.token,this.port)});}
    catch(error){return this.fail(`could not start (${error.message})`);}
    this.child=child;
    process.once('exit',this.killOnExit);
    for(const stream of [child.stdout,child.stderr])stream?.on('data',chunk=>this.relay(chunk));
    // A spawn error may come without an exit event, and an exit after an error must not log twice.
    const gone=reason=>{
      if(this.child!==child)return;
      this.child=null;process.removeListener('exit',this.killOnExit);
      if(this.state==='ready'||this.state==='starting')this.fail(reason);
    };
    child.once('error',error=>gone(`could not start (${error.message})`));
    child.once('exit',code=>gone(`exited with code ${code}`));
    for(let attempt=0;attempt<this.attempts;attempt++){
      if(this.state!=='starting')return false;
      if(await this.healthy()){
        if(this.state!=='starting')return false;
        this.state='ready';
        this.log(`[quest-helper] Bridge started on 127.0.0.1:${this.port}.`);
        return true;
      }
      await pause(this.interval);
    }
    if(this.state!=='starting')return false;
    const late=this.child;this.child=null;process.removeListener('exit',this.killOnExit);late?.kill();
    return this.fail('did not answer /health in time');
  }
  async healthy(){
    try{
      const response=await this.fetchImpl(`http://127.0.0.1:${this.port}/health`,{signal:AbortSignal.timeout(1000)});
      if(!response.ok)return false;
      const health=await response.json();
      return health?.protocol===1&&health?.status==='ok';
    }catch{return false;}
  }
  relay(chunk){
    for(const line of String(chunk).split(/\r?\n/))if(line.trim())this.log(`[quest-helper] ${line}`);
  }
  fail(reason){
    if(this.state==='stopped')return false;
    this.state='failed';
    this.log(`[quest-helper] The in-game Quest Helper is off: the bridge ${reason}.`);
    return false;
  }
  /** Settings for QuestHelperHttp: the bridge this launcher started, or null to use the env. */
  connection(){return this.state==='ready'?{port:this.port,token:this.token}:null;}
  stop(){
    this.state='stopped';
    const child=this.child;this.child=null;
    process.removeListener('exit',this.killOnExit);
    child?.kill();
  }
}

module.exports={QuestHelperLauncher,freeLoopbackPort};
