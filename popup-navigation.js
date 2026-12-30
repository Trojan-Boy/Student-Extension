document.addEventListener('DOMContentLoaded',()=>{
 document.querySelectorAll('[data-jump]').forEach(button=>{
  button.addEventListener('click',()=>{
   const section=document.getElementById(button.dataset.jump);
   if(section){section.scrollIntoView({block:'start',behavior:'auto'});const heading=section.querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}}
  });
 });
 const version=document.getElementById('vs-version');
 if(version&&globalThis.chrome?.runtime?.getManifest)version.textContent='v'+chrome.runtime.getManifest().version;
});