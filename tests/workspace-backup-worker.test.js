const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const store={}, downloads=[], calls=[];
const listeners={change:[],installed:[],message:[],download:[]};
let configured=false, fakeRemoteFile=null, fakeFolder=false;
const authToken='mock-token-not-real';
const event=key=>({addListener(fn){listeners[key].push(fn);}});
const clone=x=>JSON.parse(JSON.stringify(x));
const chrome={
 storage:{local:{async get(k){if(Array.isArray(k))return Object.fromEntries(k.map(i=>[i,clone(store[i]??null)]));return {[k]:store[k]===undefined?undefined:clone(store[k])};},async set(obj){const changes={};for(const [k,v]of Object.entries(obj)){changes[k]={oldValue:store[k],newValue:clone(v)};store[k]=clone(v);}for(const cb of listeners.change)cb(changes,'local');}},onChanged:event('change')},
 downloads:{async download(opts){downloads.push(opts);return downloads.length;},async search({id}){return [{state:'complete',filename:downloads[id-1].filename}];},onChanged:event('download')},
 runtime:{id:'testextension',getURL:p=>'chrome-extension://testextension/'+p,getManifest:()=>configured?{oauth2:{client_id:'test.apps.googleusercontent.com'}}:{},onInstalled:event('installed'),onMessage:event('message')},
 permissions:{async contains(){return true;}},
 identity:{async getAuthToken(){return {token:authToken};},async removeCachedAuthToken(){}}
};
const response=(x, status=200)=>({ok:status<300,status,async json(){return x;},async text(){return typeof x==='string'?x:JSON.stringify(x);}});
const fakeFetch=async (uri,opts={})=>{
 const u=new URL(uri);calls.push({uri,method:opts.method||'GET',body:opts.body,scope:opts.headers?.Authorization});
 if(u.pathname==='/drive/v3/files'&&opts.method==='POST'){fakeFolder=true;return response({id:'folder1'});}
 if(u.pathname==='/upload/drive/v3/files'){fakeRemoteFile='remote1';return response({id:'remote1',name:'workspaces-test.json'});}
 if(u.pathname==='/drive/v3/files/remote1')return response(JSON.stringify({format:'visual-scholar-workspaces',version:1,createdAt:'2026-01-01T00:00:00.000Z',workspaces:[{id:'remote',name:'Remote',color:'green',urls:['https://remote.example/']}]}));
 const q=u.searchParams.get('q')||'';
 if(q.includes('mimeType'))return response({files:fakeFolder?[{id:'folder1',name:'Visual Scholar Backups'}]:[]});
 if(q.includes('kind'))return response({files:fakeRemoteFile?[{id:'remote1',size:'100'}]:[]});
 throw new Error('Unexpected fake Drive URL');
};
const ctx=vm.createContext({chrome,URL,URLSearchParams,TextEncoder,crypto:require('node:crypto').webcrypto,fetch:fakeFetch,console,globalThis:null});
ctx.globalThis=ctx;ctx.importScripts=f=>vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'workspace-backup-worker.js'),'utf8'),ctx);
async function rpc(action,extra={},sender={id:'testextension',url:'chrome-extension://testextension/popup.html'}){return new Promise(resolve=>listeners.message[0]({action:'ws-backup:'+action,...extra},sender,resolve));}
(async()=>{
 const sample=[{id:'a',name:'Coding',color:'purple',urls:['https://example.com/']}];
 await chrome.storage.local.set({workspaces:sample});await rpc('status');assert.equal(downloads.length,0,'fresh defaults must not write');
 assert.equal((await rpc('local-now')).ok,true);
 assert.equal(downloads.length,1);assert.equal(downloads[0].conflictAction,'uniquify');assert.equal(downloads[0].saveAs,false);
 const payload=JSON.parse(decodeURIComponent(downloads[0].url.split(',')[1]));assert.deepEqual(payload.workspaces,sample);
 await chrome.storage.local.set({workspaces:[...sample,{id:'b',name:'Study',color:'green',urls:['https://example.org/']}]});await rpc('status');assert.equal(downloads.length,2);
 assert.equal(calls.length,0,'Drive disabled must never use network');
 const incoming={format:'visual-scholar-workspaces',version:1,createdAt:'2026-01-01T00:00:00.000Z',workspaces:[{id:'a',name:'Coding',color:'blue',urls:['https://example.net/']}]};
 assert.equal((await rpc('restore',{raw:JSON.stringify(incoming),mode:'merge'})).ok,true);await rpc('status');
 assert.deepEqual(store.workspaces[0].urls,['https://example.com/','https://example.net/']);
 assert.equal((await rpc('local-now',{}, {id:'testextension',url:'https://example.com'})).ok,false);
 assert.equal((await rpc('connect')).ok,false,'missing manifest OAuth must fail clearly');assert.match((await rpc('status')).state.driveStatus,/Google sign-in failed/);
 configured=true;const page={id:'testextension',url:'chrome-extension://testextension/drive-connect.html'};assert.equal((await rpc('status',{},page)).ok,true);assert.equal((await rpc('local-now',{},page)).ok,false);assert.equal((await rpc('connect',{},page)).ok,true);assert.equal(calls.length,0,'Connect alone must not upload links');
 assert.equal((await rpc('cloud-now')).ok,true);assert.ok(calls.some(r=>r.uri.includes('uploadType=multipart')&&r.body.includes('example.net')));
 assert.equal((await rpc('cloud-preview')).payload.workspaces[0].id,'remote');
 assert.equal((await rpc('disconnect')).ok,true);
 const before=calls.length;await chrome.storage.local.set({workspaces:sample});await rpc('status');assert.equal(calls.length,before);
 assert.equal((await rpc('local-auto',{enabled:false})).ok,true);
 const beforeDownloads=downloads.length;await chrome.storage.local.set({workspaces:[]});await rpc('status');assert.equal(downloads.length,beforeDownloads);
 console.log('Mock browser service-worker tests passed: local file, automatic snapshots, merge, sender restrictions, Drive connect/push/restore, disconnect, disabled backup.');
})().catch(err=>{console.error(err);process.exitCode=1;});
