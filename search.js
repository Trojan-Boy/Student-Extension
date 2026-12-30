// A user-visible fallback if a search provider cannot accept an automated upload.
function showCropActions(dataUrl,form,engine){
 const container=document.createElement('div');
 container.style.cssText='display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin:16px auto;max-width:360px';
 const mk=(tag,label)=>{const e=document.createElement(tag);e.textContent=label;e.style.cssText='background:#1f2937;color:#fff;border:1px solid #64748b;padding:10px 12px;border-radius:8px;font:600 13px system-ui;text-decoration:none;cursor:pointer';return e;};
 const retry=mk('button','Search image');retry.type='button';retry.addEventListener('click',()=>form.submit());container.appendChild(retry);
 const download=mk('a','Download crop');download.href=dataUrl;download.download='visual-scholar-crop.png';container.appendChild(download);
 const provider=mk('a','Open search provider');provider.href=engine==='yandex'?'https://yandex.com/images/':'https://lens.google.com/';provider.target='_blank';provider.rel='noopener noreferrer';container.appendChild(provider);
 document.body.appendChild(container);
}

// search.js - Local dynamic form uploader

document.addEventListener('DOMContentLoaded', () => {
  // Request cropped image dynamically from in-memory service worker transit
  chrome.runtime.sendMessage({ action: "get-temp-image" }, (response) => {
    const dataUrl = response?.croppedDataUrl;
    
    if (!dataUrl) {
      document.getElementById('status-text').textContent = 'Error: No image source found or link expired.';
      return;
    }

    // Read configured search engine to submit properly
    chrome.storage.local.get(['searchEngine'], (result) => {
      const engine = result.searchEngine || 'google-lens';
      const statusText = document.getElementById('status-text');
      const form = document.getElementById('upload-form');
      
      // Helper: Convert base64 data URL to Blob
      function dataURLtoBlob(dataurl) {
        const arr = dataurl.split(',');
        const mime = arr[0].match(/:(.*?);/)[1];
        const bstr = atob(arr[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
          u8arr[n] = bstr.charCodeAt(n);
        }
        return new Blob([u8arr], { type: mime });
      }

      try {
        const blob = dataURLtoBlob(dataUrl);
        const file = new File([blob], 'screenshot.png', { type: 'image/png' });
        
        // Inject file into file input using HTML5 DataTransfer API (programmatic file assignment)
        const container = new DataTransfer();
        container.items.add(file);

        if (engine === 'yandex') {
          statusText.textContent = 'Searching image on Yandex...';
          form.action = 'https://yandex.com/images/search';
          
          // RPT parameter (tells Yandex to open ImageView search)
          const rptInput = document.createElement('input');
          rptInput.type = 'hidden';
          rptInput.name = 'rpt';
          rptInput.value = 'imageview';
          form.appendChild(rptInput);
          
          // File input
          const fileInput = document.createElement('input');
          fileInput.type = 'file';
          fileInput.name = 'upfile';
          fileInput.files = container.files;
          form.appendChild(fileInput);
          
        } else {
          // Default: Google Lens
          statusText.textContent = 'Searching image on Google Lens...';
          form.action = 'https://lens.google.com/v3/upload';
          
          // File input
          const fileInput = document.createElement('input');
          fileInput.type = 'file';
          fileInput.name = 'encoded_image';
          fileInput.files = container.files;
          form.appendChild(fileInput);
        }
        
        showCropActions(dataUrl,form,engine);
        // Try top-level search; manual controls remain if it does not navigate.
        setTimeout(() => {
          try{form.submit();}catch{statusText.textContent='Automatic search could not start. Use Search image or download the crop.';}
        }, 300);
        
      } catch (err) {
        console.error(err);
        statusText.textContent = 'Failed to prepare image search: ' + err.message;
      }
    });
  });
});
