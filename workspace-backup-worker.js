/* Local immutable backup + opt-in least-privilege Drive synchronization. */
importScripts('workspace-backup-core.js');
const WSB=globalThis.VisualScholarBackup;
const CFG='workspaceBackupConfig', STATE='workspaceBackupState';
const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.file';
const DRIVE_ORIGIN='https://www.googleapis.com/*';
const DRIVE='https://www.googleapis.com/drive/v3/files';
const UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MARKER='visual-scholar-workspaces-v1';
let queue=Promise.resolve();
function serial(fn) {const result=queue.then(fn,fn);queue=result.catch(()=>{});return result;}
async function state(patch){const s=(await chrome.storage.local.get(STATE))[STATE]||{};await chrome.storage.local.set({[STATE]:{...s,...patch}});}
async function config(){return {localAuto:true,driveAuto:false,...(await chrome.storage.local.get(CFG))[CFG]};}
async function setConfig(patch){await chrome.storage.local.set({[CFG]:{...(await config()),...patch}});}
async function workspaceList(){const r=await chrome.storage.local.get('workspaces');if(!Array.isArray(r.workspaces)) throw new Error('No workspace data yet. Open the dashboard first.');return r.workspaces;}
function explain(err){return err instanceof Error?err.message:'Backup operation failed';}
async function localBackup(payload){
  const filename='Visual Scholar/'+WSB.filename(payload);
  const url='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(payload,null,2));
  const id=await chrome.downloads.download({url,filename,conflictAction:'uniquify',saveAs:false});
  await state({localStatus:'Saving local backup…',localDownloadId:id,localFilename:filename});
  // A download may finish before state is saved; check current state as well.
  const match=(await chrome.downloads.search({id}))[0];
  if(match?.state==='complete') await state({localStatus:'Saved locally',localSavedAt:new Date().toISOString(),localFilename:match.filename||filename});
  if(match?.state==='interrupted') throw new Error('Local download was interrupted');
  return {id,filename};
}
chrome.downloads.onChanged.addListener(delta=>{
  if(!delta.state) return;
  (async()=>{const s=(await chrome.storage.local.get(STATE))[STATE]||{};if(s.localDownloadId!==delta.id)return;if(delta.state.current==='complete'){const file=(await chrome.downloads.search({id:delta.id}))[0];await state({localStatus:'Saved locally',localSavedAt:new Date().toISOString(),localFilename:file?.filename||s.localFilename});}else if(delta.state.current==='interrupted') await state({localStatus:'Local backup interrupted; retry Backup now.'});})().catch(()=>{});
});
/* Browser-specific Google OAuth: native Chrome identity or Edge web flow. */
const WS_EDGE_TOKEN='wsDriveSessionToken';
const isEdgeOAuth=()=>typeof navigator!=='undefined' && /Edg\//.test(navigator.userAgent||'') || typeof chrome.identity?.getAuthToken!=='function';
async function edgeClientId(){
  try {const r=await fetch(chrome.runtime.getURL('drive-oauth-config.json'));if(!r.ok)return '';const c=await r.json();return typeof c.edgeWebClientId==='string'?c.edgeWebClientId:'';}catch{return '';}
}
async function driveConfigured(){
  return isEdgeOAuth()?Boolean(await edgeClientId()):Boolean(chrome.runtime.getManifest().oauth2?.client_id);
}
async function clearEdgeAccess(){
  if(chrome.storage.session) await chrome.storage.session.remove(WS_EDGE_TOKEN);
}
async function edgeAccess(interactive){
  const clientId=await edgeClientId();
  if(!clientId)throw new Error('Edge Google OAuth setup required: configure an authorized Web application Client ID and exact redirect URI.');
  const redirect=chrome.identity.getRedirectURL('drive-oauth');
  const cached=chrome.storage.session?(await chrome.storage.session.get(WS_EDGE_TOKEN))[WS_EDGE_TOKEN]:null;
  if(!interactive && cached?.expiresAt>Date.now()+60000 && cached?.accessToken)return cached.accessToken;
  if(typeof chrome.identity.launchWebAuthFlow!=='function')throw new Error('This browser does not support the Google sign-in flow.');
  const stateValue=crypto.randomUUID()+crypto.randomUUID();
  const params=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:'token',scope:DRIVE_SCOPE,state:stateValue,prompt:interactive?'select_account':'none'});
  let returned;
  try{returned=await chrome.identity.launchWebAuthFlow({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params,interactive});}
  catch {throw new Error(interactive?'Google sign-in cancelled or unavailable. Check the authorized redirect URI.':'Google session is no longer available; Connect Drive again. Local backups continue.');}
  if(typeof returned!=='string')throw new Error('No OAuth response. Connect Drive again.');
  const result=new URL(returned), expected=new URL(redirect);
  if(result.origin!==expected.origin||result.pathname!==expected.pathname)throw new Error('Unexpected authorization redirect; no token accepted.');
  const p=new URLSearchParams(result.hash.slice(1));
  if(p.get('state')!==stateValue)throw new Error('Google authorization state did not match.');
  if(p.get('error'))throw new Error('Google consent was not granted. Connect Drive again.');
  const access=p.get('access_token'), expiry=Number(p.get('expires_in'));
  if(!access||!Number.isFinite(expiry)||expiry<=0||!String(p.get('scope')||'').split(' ').includes(DRIVE_SCOPE))throw new Error('Google did not return the required Drive permission.');
  if(chrome.storage.session)await chrome.storage.session.set({[WS_EDGE_TOKEN]:{accessToken:access,expiresAt:Date.now()+Math.min(expiry,3600)*1000}});
  return access;
}
async function token(interactive=false){
  if(!await driveConfigured()) throw new Error('Google Drive setup required: configure the OAuth client ID for this browser, reload, then Connect.');
  if(!await chrome.permissions.contains({origins:[DRIVE_ORIGIN]})) throw new Error('Allow the optional Google Drive API permission first.');
  if(isEdgeOAuth())return edgeAccess(interactive);
  let result;
  try{result=await chrome.identity.getAuthToken({interactive,scopes:[DRIVE_SCOPE]});}catch(e){throw new Error('Chrome Google sign-in failed: '+explain(e)+'. Check your Chrome profile, test user, and extension Item ID.');}
  const access=typeof result==='string'?result:result?.token;
  if(!access) throw new Error('Google authorization unavailable');
  return access;
}

async function request(url,access,options={}){
  const response=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+access}});
  if(response.status===401){if(isEdgeOAuth())await clearEdgeAccess();else await chrome.identity.removeCachedAuthToken({token:access});throw new Error('Google authorization expired; Connect Drive again.');}
  if(!response.ok) throw new Error('Google Drive request failed (HTTP '+response.status+'). Local backup remains independent.');
  return response;
}
async function listFiles(access,q,extra={}){
  const p=new URLSearchParams({q,fields:'nextPageToken,files(id,name,modifiedTime,mimeType,size)',pageSize:'100',...extra});
  const files=[]; let page;
  do{if(page)p.set('pageToken',page);const r=await(await request(DRIVE+'?'+p,access)).json();files.push(...(r.files||[]));page=r.nextPageToken;}while(page&&files.length<1000);
  return files;
}
const folderQuery="trashed = false and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='visualScholar' and value='"+FOLDER_MARKER+"' }";
async function getFolder(access,create){
  const folders=await listFiles(access,folderQuery,{orderBy:'createdTime'});
  if(folders.length) return folders[0].id;
  if(!create) return null;
  const folder=await(await request(DRIVE+'?fields=id',access,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Visual Scholar Backups',mimeType:'application/vnd.google-apps.folder',appProperties:{visualScholar:FOLDER_MARKER}})})).json();
  return folder.id;
}
async function cloudPush(payload,access){
  const folder=await getFolder(access,true);
  const filename=WSB.filename(payload);
  const meta={name:filename,parents:[folder],mimeType:'application/json',appProperties:{visualScholar:FOLDER_MARKER,kind:'workspace-backup'}};
  const boundary='vs_'+crypto.randomUUID().replaceAll('-','');
  const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(payload,null,2)+'\r\n--'+boundary+'--\r\n';
  const r=await(await request(UPLOAD+'?uploadType=multipart&fields=id,name,modifiedTime',access,{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();
  await state({driveStatus:'Saved in Google Drive',driveSavedAt:new Date().toISOString(),driveFilename:r.name});
  return {filename:r.name};
}
async function cloudLatest(access){
  const folder=await getFolder(access,false);
  if(!folder) throw new Error('No Visual Scholar backup folder exists in this Drive account.');
  if(!/^[\w-]+$/.test(folder))throw new Error('Drive folder ID invalid');
  const found=await listFiles(access,"trashed = false and '"+folder+"' in parents and appProperties has { key='kind' and value='workspace-backup' }",{orderBy:'modifiedTime desc'});
  if(!found.length) throw new Error('No Drive workspace backup found.');
  const f=found[0];
  if(Number(f.size)>WSB.MAX_BYTES) throw new Error('Drive backup exceeds size limit.');
  const body=await(await request(DRIVE+'/'+encodeURIComponent(f.id)+'?alt=media',access)).text();
  return WSB.parse(body);
}
async function snapshot(list, opts={}){
  const record=WSB.make(list), c=await config();
  let localError=null, driveError=null;
  if(opts.forceLocal||c.localAuto){try{await localBackup(record);}catch(e){localError=explain(e);await state({localStatus:'Local backup failed: '+localError});}}
  if(c.driveAuto&&opts.allowDrive!==false){try{await cloudPush(record,await token(false));}catch(e){driveError=explain(e);await state({driveStatus:'Drive backup failed: '+driveError});}}
  return {localError,driveError};
}
// Existing profile changes save a new version; first-run defaults never overwrite anything.
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!changes.workspaces||changes.workspaces.oldValue===undefined)return;
  const next=changes.workspaces.newValue;
  if(!Array.isArray(next))return;
  serial(()=>snapshot(next)).catch(e=>state({localStatus:'Backup failed: '+explain(e)}).catch(()=>{}));
});
chrome.runtime.onInstalled.addListener(details=>{
  if(details.reason==='update') serial(async()=>{const r=await chrome.storage.local.get('workspaces');if(Array.isArray(r.workspaces)&&r.workspaces.length)await snapshot(r.workspaces,{allowDrive:false});}).catch(e=>state({localStatus:'Initial backup failed: '+explain(e)}).catch(()=>{}));
});
chrome.runtime.onMessage.addListener((req,sender,respond)=>{
  if(!req || typeof req.action!=='string'||!req.action.startsWith('ws-backup:'))return;
  const actionName=req.action.slice(10);
  const popup=sender.url===chrome.runtime.getURL('popup.html');
  const drivePage=sender.url===chrome.runtime.getURL('drive-connect.html')&&['status','connect','cloud-now'].includes(actionName);
  if(sender.id!==chrome.runtime.id||(!popup&&!drivePage)){respond({ok:false,error:'Backup requests must come from an authorized extension page'});return false;}
  serial(async()=>{
    const action=req.action.slice(10);
    if(action==='status') return {config:await config(),state:(await chrome.storage.local.get(STATE))[STATE]||{},driveConfigured:await driveConfigured(),driveProvider:isEdgeOAuth()?'Edge Web OAuth':'Chrome Extension OAuth',redirectUri:isEdgeOAuth()?chrome.identity.getRedirectURL('drive-oauth'):null};
    if(action==='local-now'){const result=await snapshot(await workspaceList(),{forceLocal:true,allowDrive:false});if(result.localError)throw new Error(result.localError);return result;}
    if(action==='local-auto'){await setConfig({localAuto:req.enabled===true});return {};}
    if(action==='connect'){
      await state({driveStatus:'Opening Google sign-in…'});
      try{await token(true);await setConfig({driveAuto:true});await state({driveStatus:'Connected. Use Backup to Drive now or future workspace edits will sync.'});return {};}
      catch(e){await state({driveStatus:'Google sign-in failed: '+explain(e)});throw e;}
    }
    if(action==='disconnect'){if(isEdgeOAuth())await clearEdgeAccess();await setConfig({driveAuto:false});await state({driveStatus:'Drive sync disabled. Existing backups retained.'});return {};}
    if(action==='cloud-now'){if(!(await config()).driveAuto)throw new Error('Connect Drive first.');await cloudPush(WSB.make(await workspaceList()),await token(false));return {};}
    if(action==='cloud-preview'){if(!(await config()).driveAuto)throw new Error('Connect Drive first.');return {payload:await cloudLatest(await token(false))};}
    if(action==='restore'){
      const incoming=WSB.parse(req.raw), current=await workspaceList();
      // Version the current workspace before an intentional destructive replace.
      if(req.mode==='replace'){const before=await snapshot(current,{forceLocal:true,allowDrive:false});if(before.localError)throw new Error('Cannot replace until current backup succeeds: '+before.localError);}
      const list=req.mode==='replace'?incoming.workspaces:WSB.merge(current,incoming.workspaces);
      await chrome.storage.local.set({workspaces:list});return {summary:WSB.summary(list)};
    }
    throw new Error('Unknown backup action');
  }).then(result=>respond({ok:true,...result})).catch(e=>respond({ok:false,error:explain(e)}));
  return true;
});
