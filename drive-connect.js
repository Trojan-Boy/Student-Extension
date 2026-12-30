document.addEventListener('DOMContentLoaded',()=>{
 const el=id=>document.getElementById(id), text=(id,v)=>{el(id).textContent=v;};
 let busy=false,configured=false,connected=false;
 async function rpc(action){const r=await chrome.runtime.sendMessage({action:'ws-backup:'+action});if(!r?.ok)throw Error(r?.error||'Reload Visual Scholar and try again.');return r;}
 const announce=s=>text('status',s);
 const sync=()=>{el('continue').disabled=busy||!configured;el('backup').disabled=busy||!connected;};
 async function refresh(){
   try{
     const r=await rpc('status');configured=!!r.driveConfigured;connected=!!r.config.driveAuto;
     text('provider',r.driveProvider);text('connection',connected?'Connected':'Not connected');
     el('setup').hidden=configured;el('extension-id').value=chrome.runtime.id;
     el('redirect-section').hidden=!r.redirectUri;el('redirect-uri').value=r.redirectUri||'';
     text('setup-text',r.redirectUri?'Edge requires a Web application OAuth client registered for the exact redirect URI below. Ask the extension developer to configure that public Client ID.':'Chrome requires a Chrome Extension OAuth client for the displayed extension ID. Reload the correct updated extension if you already configured it.');
   }catch(e){announce(e.message);}
   sync();
 }
 async function run(fn){if(busy)return;busy=true;sync();try{await fn();}catch(e){announce(e.message);}finally{busy=false;await refresh();}}
 async function copy(id){try{await navigator.clipboard.writeText(el(id).value);announce('Copied.');}catch{el(id).select();announce('Select and copy the value manually.');}}
 el('copy-id').addEventListener('click',()=>copy('extension-id'));
 el('copy-redirect').addEventListener('click',()=>copy('redirect-uri'));
 el('continue').addEventListener('click',()=>run(async()=>{
   announce('Opening Google authorization…');
   const allowed=await chrome.permissions.request({origins:['https://www.googleapis.com/*']});
   if(!allowed)throw Error('Google Drive permission was not granted.');
   await rpc('connect');announce('Connected successfully. Choose Backup to Drive to save your first copy.');
 }));
 el('backup').addEventListener('click',()=>run(async()=>{announce('Saving workspace backup…');await rpc('cloud-now');announce('Workspace backup saved in Google Drive.');}));
 chrome.storage.onChanged.addListener((c,area)=>{if(area==='local'&&(c.workspaceBackupState||c.workspaceBackupConfig)&&!busy)refresh();});
 refresh();
});
