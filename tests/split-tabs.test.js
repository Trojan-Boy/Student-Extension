const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const make=({native=true,group=-1,fail=false}={})=>{
 const list=[{id:1,index:0,windowId:7,groupId:-1,active:true},{id:2,index:1,windowId:7,groupId:-1},{id:3,index:2,windowId:7,groupId:group}];
 const calls=[];
 const chrome={tabs:{async get(id){return {...list.find(t=>t.id===id)};},async move(id,{index}){calls.push(['move',id,index]);const i=list.findIndex(t=>t.id===id);const [tab]=list.splice(i,1);list.splice(index,0,tab);list.forEach((t,i)=>t.index=i);},async update(...args){calls.push(['activate',...args]);}},windows:{async get(){return {id:7,type:'normal',state:'maximized',left:0,top:0,width:1600,height:900};},async update(...args){calls.push(['window',...args]);},async create(opts){calls.push(['create',opts]);}}};
 if(native)chrome.tabs.createSplit=async ids=>{calls.push(['split',...ids]);if(fail)throw Error('native failed');return 42;};
 const ctx=vm.createContext({chrome});vm.runInContext(read('split-tabs.js'),ctx);
 return {pair:ctx.VisualScholarSplitTabs.pair,available:ctx.VisualScholarSplitTabs.nativeAvailable,list,calls};
};
(async()=>{
 let x=make();assert.equal(x.available(),true);assert.equal((await x.pair(1,3)).mode,'native');assert.equal(x.list[1].id,3);assert.deepEqual(x.calls.map(c=>c[0]),['move','split']);
 x=make();assert.equal((await x.pair(1,2)).mode,'native');assert.deepEqual(x.calls.map(c=>c[0]),['split']);
 x=make({fail:true});await assert.rejects(x.pair(1,3),/native failed/);assert.equal(x.list[2].id,3);
 x=make({group:5});await assert.rejects(x.pair(1,3),/matching/);assert.equal(x.calls.length,0);await assert.rejects(x.pair(1,3,'windows'),/ungrouped/);
 x=make({native:false});assert.equal(x.available(),false);await assert.rejects(x.pair(1,2),/unavailable/);assert.equal((await x.pair(1,2,'windows')).mode,'windows');assert.equal(x.calls.at(-1)[1].tabId,2);assert.equal(x.calls.at(-1)[1].left,800);
 x=make();await assert.rejects(x.pair(1,1),/another/);
 const html=read('popup.html'),bg=read('background.js'),ui=read('split-tabs-ui.js');
 assert.ok(html.indexOf('vs-split-select')<html.indexOf('btn-split-view'));assert.ok(!bg.includes('chrome.action.onClicked.addListener'));assert.ok(ui.includes("action:'split-existing-tabs'")&&!ui.includes('trigger-capture'));
 const nodes={};function node(){return {value:'',textContent:'',hidden:false,disabled:false,children:[],listeners:{},replaceChildren(){this.children=[];},append(el){this.children.push(el);},addEventListener(name,fn){this.listeners[name]=fn;}};}
 let init,closed=false,sent=[];
 const doc={getElementById(id){return nodes[id]??=node();},createElement(){return node();},addEventListener(name,fn){init=fn;}};
 const popupChrome={tabs:{async query(){return [{id:1,active:true,title:'First',index:0},{id:2,title:'Second',index:1}];},createSplit(){}},runtime:{async sendMessage(m){sent.push(m);return {success:true};}}};
 vm.runInNewContext(ui,{document:doc,chrome:popupChrome,window:{close(){closed=true;}}});await init();
 assert.equal(sent.length,0);assert.equal(nodes['vs-split-select'].children[1].textContent,'Second');
 nodes['vs-split-select'].value='2';nodes['vs-split-select'].listeners.change();await nodes['vs-split-start'].listeners.click();
 assert.equal(sent[0].action,'split-existing-tabs');assert.equal(sent[0].sourceId,1);assert.equal(sent[0].targetId,2);assert.equal(closed,true);
 console.log('Split chooser default, native pairing, adjacency, failure rollback, explicit window mode and no automatic capture passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
