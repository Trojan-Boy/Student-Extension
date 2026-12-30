/* Workspace backup schema: only group names/colors/URLs, never screenshots or history. */
(function(root) {
  'use strict';
  const COLORS = new Set(['grey','blue','red','yellow','green','pink','purple','cyan','orange']);
  const FORMAT = 'visual-scholar-workspaces';
  const MAX_BYTES = 1024 * 1024;
  function text(value, max, label) {
    if (typeof value !== 'string' || value.length > max || !value.trim()) throw new Error('Invalid '+label);
    return value.trim();
  }
  function safeUrl(raw) {
    const u = new URL(text(raw, 4096, 'URL'));
    if (!['http:','https:'].includes(u.protocol) || u.username || u.password) throw new Error('Only HTTP(S) links without embedded credentials are supported');
    return u.href;
  }
  function normalize(list) {
    if (!Array.isArray(list) || list.length > 500) throw new Error('Invalid workspace list (maximum 500 groups)');
    const out=[], ids=new Set();
    let count=0;
    for (const row of list) {
      if (!row || typeof row !== 'object') throw new Error('Invalid workspace');
      const id=text(String(row.id ?? ''),128,'workspace ID');
      if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw new Error('Invalid or duplicate workspace ID');
      ids.add(id);
      const name=text(row.name,160,'workspace name');
      if (!Array.isArray(row.urls) || row.urls.length>5000) throw new Error('Invalid link list');
      count+=row.urls.length;
      if(count>10000) throw new Error('Too many links');
      const urls=[...new Set(row.urls.map(safeUrl))];
      out.push({id,name,color:COLORS.has(row.color)?row.color:'blue',urls});
    }
    return out;
  }
  function make(list, iso=new Date().toISOString()) {
    const payload={format:FORMAT,version:1,createdAt:iso,workspaces:normalize(list)};
    if(new TextEncoder().encode(JSON.stringify(payload)).length>MAX_BYTES) throw new Error('Workspace backup exceeds 1 MiB limit');
    return payload;
  }
  function parse(raw) {
    if(typeof raw!=='string' || new TextEncoder().encode(raw).length>MAX_BYTES) throw new Error('Invalid or oversized backup');
    const parsed=JSON.parse(raw);
    if(Array.isArray(parsed)) return make(parsed);
    if(!parsed || parsed.format!==FORMAT || parsed.version!==1) throw new Error('Unsupported backup format');
    if(typeof parsed.createdAt!=='string'||!Number.isFinite(Date.parse(parsed.createdAt))) throw new Error('Invalid backup date');
    return make(parsed.workspaces,parsed.createdAt);
  }
  function merge(current, incoming) {
    const a=normalize(current), b=normalize(incoming), keyed=new Map(a.map(x=>[x.id,x]));
    for (const w of b) {
      const existing=keyed.get(w.id);
      if(existing) existing.urls=[...new Set([...existing.urls,...w.urls])];
      else {a.push(w);keyed.set(w.id,w);}
    }
    return normalize(a);
  }
  function summary(list) {const normalized=normalize(list);return {groups:normalized.length,links:normalized.reduce((n,x)=>n+x.urls.length,0)};}
  function filename(payload) {return 'workspaces-'+payload.createdAt.replace(/[^0-9TZ]/g,'-')+'.json';}
  const api={make,parse,normalize,merge,summary,filename,MAX_BYTES};
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  root.VisualScholarBackup=api;
})(globalThis);
