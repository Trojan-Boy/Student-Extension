// Pair actual existing tabs; never capture, copy URLs, or embed third-party pages.
(function(){
  const tabsApi=()=>globalThis.browser?.tabs?.createSplit?globalThis.browser.tabs:chrome.tabs;
  const inSplit=t=>Number.isInteger(t.splitViewId)&&t.splitViewId>=0;
  const group=t=>t.groupId??-1;
  function sameState(a,b){return a.windowId===b.windowId&&!!a.pinned===!!b.pinned&&group(a)===group(b);}
  function nativeAvailable(){return typeof tabsApi().createSplit==='function';}
  async function pair(sourceId,targetId,mode='native'){
    if(!Number.isInteger(sourceId)||!Number.isInteger(targetId)||sourceId===targetId)throw new Error('Choose another open tab.');
    const [source,target]=await Promise.all([chrome.tabs.get(sourceId),chrome.tabs.get(targetId)]);
    if(source.windowId!==target.windowId)throw new Error('Choose a tab in the current window.');
    if(inSplit(source)||inSplit(target)){
      if(inSplit(source)&&source.splitViewId===target.splitViewId)return {success:true,mode:'native'};
      throw new Error('A selected tab already belongs to a split. Unsplit it in the browser first.');
    }
    if(mode==='native'){
      if(!nativeAvailable())throw new Error('Native split is unavailable here. Choose side-by-side windows instead.');
      if(!sameState(source,target))throw new Error('Native split needs matching tab groups and pin status. Choose a compatible tab.');
      let moved=false;
      try{
        if(Math.abs(source.index-target.index)!==1){
          const desired=target.index<source.index?source.index:source.index+1;
          await chrome.tabs.move(targetId,{index:desired});moved=true;
        }
        const [a,b]=await Promise.all([chrome.tabs.get(sourceId),chrome.tabs.get(targetId)]);
        if(!sameState(a,b)||Math.abs(a.index-b.index)!==1)throw new Error('The tabs could not be placed next to each other.');
        await tabsApi().createSplit([sourceId,targetId]);
        return {success:true,mode:'native'};
      }catch(e){
        if(moved){try{await chrome.tabs.move(targetId,{index:target.index});}catch{}}
        throw e;
      }
    }
    if(mode!=='windows')throw new Error('Unknown split mode.');
    if(target.pinned||group(target)!==-1)throw new Error('Use an unpinned, ungrouped second tab for side-by-side windows.');
    const original=await chrome.windows.get(source.windowId);
    if(original.type&&original.type!=='normal')throw new Error('Open a normal browser window first.');
    const {left,top,width,height}=original;
    if(![left,top,width,height].every(Number.isFinite)||width<1000||height<400)
      throw new Error('Maximize the browser window first, then try side-by-side again.');
    const half=Math.floor(width/2);
    const restore=async()=>{
      try{
        if(original.state&&original.state!=='normal')await chrome.windows.update(original.id,{state:original.state});
        else await chrome.windows.update(original.id,{left,top,width,height});
      }catch{}
    };
    try{
      if(original.state!=='normal')await chrome.windows.update(original.id,{state:'normal'});
      await chrome.windows.update(original.id,{left,top,width:half,height});
      await chrome.tabs.update(sourceId,{active:true});
      await chrome.windows.create({tabId:targetId,type:'normal',left:left+half,top,width:width-half,height,focused:true});
      return {success:true,mode:'windows'};
    }catch(e){await restore();throw e;}
  }
  globalThis.VisualScholarSplitTabs={pair,nativeAvailable};
})();
