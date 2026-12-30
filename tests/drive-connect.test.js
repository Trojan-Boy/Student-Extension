const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const nodes={},calls=[];let start,configured=true,connected=false,fail=false;
function node(){return {textContent:'',value:'',hidden:false,disabled:false,listeners:{},addEventListener(name,fn){this.listeners[name]=fn;}};}
const document={getElementById(id){return nodes[id]??=node();},addEventListener(name,fn){start=fn;}};
const chrome={runtime:{id:'test-extension',async sendMessage(m){calls.push(m.action);if(m.action==='ws-backup:status')return {ok:true,driveConfigured:configured,config:{driveAuto:connected},driveProvider:configured?'Chrome Extension OAuth':'Edge Web OAuth',redirectUri:configured?null:'https://test.chromiumapp.org/drive-oauth'};if(m.action==='ws-backup:connect'){if(fail)return {ok:false,error:'User cancelled'};connected=true;return {ok:true};}return {ok:true};}},permissions:{async request(){calls.push('permission');return true;}},storage:{onChanged:{addListener(){}}}};
(async()=>{
 vm.runInNewContext(read('drive-connect.js'),{document,chrome,navigator:{clipboard:{async writeText(v){calls.push(v);}}}});
 start();await new Promise(r=>setImmediate(r));
 assert.equal(nodes.continue.disabled,false);assert.equal(nodes.setup.hidden,true);assert.deepEqual(calls,['ws-backup:status']);
 fail=true;await nodes.continue.listeners.click();assert.equal(nodes.status.textContent,'User cancelled');
 fail=false;await nodes.continue.listeners.click();assert.equal(nodes.connection.textContent,'Connected');assert.equal(nodes.backup.disabled,false);
 await nodes.backup.listeners.click();assert.match(nodes.status.textContent,/saved/);
 configured=false;connected=false;await nodes.continue.listeners.click();assert.equal(nodes.setup.hidden,false);assert.equal(nodes['redirect-uri'].value,'https://test.chromiumapp.org/drive-oauth');assert.equal(nodes.continue.disabled,true);
 await nodes['copy-redirect'].listeners.click();assert.equal(calls.at(-1),'https://test.chromiumapp.org/drive-oauth');
 const popup=read('workspace-backup-ui.js');assert.ok(popup.includes("el('ws-drive-setup-link').addEventListener('click'"));assert.ok(popup.includes("run(el('ws-drive-login'),async()=>"));assert.ok(popup.includes("await rpc('connect')"));assert.ok(!popup.includes("el('ws-drive-login').addEventListener('click',async()=>{try{await chrome.tabs.create"));
 console.log('Drive authorization page, persistent sign-in errors, account consent, backup and copy redirect passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
