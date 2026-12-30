/* Workspace backup/restore UI, never reads history/screenshot storage. */
document.addEventListener('DOMContentLoaded',()=>{
 const el=id=>document.getElementById(id), msg=el('ws-backup-status'), box=el('ws-backup-preview');
 let pending=null,driveConfigured=false;
 const tell=(text)=>{msg.textContent=text;};
 async function rpc(name, extra={}){const r=await chrome.runtime.sendMessage({action:'ws-backup:'+name,...extra});if(!r?.ok)throw new Error(r?.error||'Reload the extension and try again.');return r;}
 async function refresh(){try{const r=await rpc('status');el('ws-backup-auto').checked=r.config.localAuto;el('ws-drive-connected').textContent=r.config.driveAuto?'Enabled':'Not connected';driveConfigured=!!r.driveConfigured;el('ws-drive-setup').hidden=driveConfigured;const s=r.state;el('ws-backup-local-state').textContent=s.localStatus||'';el('ws-backup-drive-state').textContent=s.driveStatus||'';el('ws-drive-login').disabled=false;el('ws-drive-now').disabled=!r.config.driveAuto;el('ws-drive-restore').disabled=!r.config.driveAuto;el('ws-drive-off').disabled=!r.config.driveAuto;}catch(e){tell(e.message);}}
 function run(btn,fn){btn.addEventListener('click',async()=>{btn.disabled=true;try{await fn();}catch(e){tell(e.message);}finally{btn.disabled=false;await refresh();}});}
 function showPreview(payload){pending=payload;const s=VisualScholarBackup.summary(payload.workspaces);box.hidden=false;el('ws-backup-preview-label').textContent=s.groups+' workspaces / '+s.links+' links • '+new Date(payload.createdAt).toLocaleString();tell('Choose Merge (safe default) or Replace.');}
 run(el('ws-local-now'),async()=>{await rpc('local-now');tell('Local download started; check backup status below.');});
 el('ws-backup-auto').addEventListener('change',async()=>{try{await rpc('local-auto',{enabled:el('ws-backup-auto').checked});tell('Local backup preference saved.');}catch(e){tell(e.message);}await refresh();});
 el('ws-drive-setup-link').addEventListener('click',async()=>{try{await chrome.tabs.create({url:chrome.runtime.getURL('drive-connect.html')});window.close();}catch(e){tell(e.message);}});
 run(el('ws-drive-login'),async()=>{if(!driveConfigured)throw new Error('Google OAuth is not configured for this browser. Use View setup to copy the developer details.');tell('Opening Google sign-in…');const granted=await chrome.permissions.request({origins:['https://www.googleapis.com/*']});if(!granted)throw new Error('Google Drive permission not granted');await rpc('connect');tell('Connected. Use Backup to Drive for your first copy.');});
 run(el('ws-drive-now'),async()=>{await rpc('cloud-now');tell('Workspace backup saved in Google Drive.');});
 run(el('ws-drive-off'),async()=>{await rpc('disconnect');tell('Drive sync disabled; existing files remain.');});
 run(el('ws-drive-restore'),async()=>{const r=await rpc('cloud-preview');showPreview(r.payload);});
 el('ws-backup-file').addEventListener('change',async event=>{try{const f=event.target.files[0];if(!f)return;if(f.size>VisualScholarBackup.MAX_BYTES)throw new Error('Backup file too large');showPreview(VisualScholarBackup.parse(await f.text()));}catch(e){tell(e.message);}finally{event.target.value='';}});
 run(el('ws-restore-merge'),async()=>{if(!pending)return;const r=await rpc('restore',{raw:JSON.stringify(pending),mode:'merge'});tell('Restored '+r.summary.groups+' workspaces and '+r.summary.links+' links.');box.hidden=true;pending=null;});
 run(el('ws-restore-replace'),async()=>{if(!pending)return;if(!window.confirm('Replace all current workspaces with this backup? A local copy of current workspaces will be saved first.'))return;const r=await rpc('restore',{raw:JSON.stringify(pending),mode:'replace'});tell('Restored '+r.summary.groups+' workspaces and '+r.summary.links+' links.');box.hidden=true;pending=null;});
 el('ws-restore-cancel').addEventListener('click',()=>{box.hidden=true;pending=null;tell('Restore cancelled.');});
 chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.workspaceBackupState||changes.workspaceBackupConfig))refresh();});
 refresh();
});
