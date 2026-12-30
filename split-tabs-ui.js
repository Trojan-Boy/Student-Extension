// Open tab chooser by default when the action popup appears.
document.addEventListener('DOMContentLoaded',async()=>{
  const choose=document.getElementById('vs-split-select'),sourceLabel=document.getElementById('vs-current-tab');
  const primary=document.getElementById('vs-split-start'),fallback=document.getElementById('vs-split-windows');
  const status=document.getElementById('vs-split-status'),native=typeof (globalThis.browser?.tabs?.createSplit||chrome.tabs.createSplit)==='function';
  let sourceId=null,busy=false;
  const label=t=>t.title||t.url||('Tab '+(t.index+1));
  function sync(){primary.disabled=busy||!choose.value||!native;fallback.disabled=busy||!choose.value;}
  function message(t){status.textContent=t;status.hidden=!t;}
  async function load(){
    try{
      const tabs=await chrome.tabs.query({currentWindow:true});
      const active=tabs.find(t=>t.active);
      sourceId=active?.id??null;
      sourceLabel.textContent=active?label(active):'No active tab';
      const others=tabs.filter(t=>Number.isInteger(t.id)&&t.id!==sourceId);
      choose.replaceChildren();
      const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=others.length?'Choose an open tab…':'Open another tab first';choose.append(placeholder);
      for(const t of others){const option=document.createElement('option');option.value=String(t.id);option.textContent=label(t);choose.append(option);}
      if(!native)message('Native Split View is unavailable in this browser. Use side-by-side windows.');
      sync();
    }catch(e){message('Could not list tabs: '+e.message);sync();}
  }
  async function start(mode){
    if(busy||sourceId===null||!choose.value)return;
    busy=true;sync();message('');
    try{
      const response=await chrome.runtime.sendMessage({action:'split-existing-tabs',sourceId,targetId:Number(choose.value),mode});
      if(!response?.success)throw new Error(response?.error||'Could not split tabs.');
      window.close();
    }catch(e){message(e.message);}
    finally{busy=false;sync();}
  }
  primary.hidden=!native;
  choose.addEventListener('change',sync);
  primary.addEventListener('click',()=>start('native'));
  fallback.addEventListener('click',()=>start('windows'));
  await load();
});
