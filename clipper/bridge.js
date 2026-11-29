if (location.hash === '#receive-clip') {
  const origin=location.origin;
  window.addEventListener('message',async event=>{
    if(event.source!==window || event.origin!==origin) return;
    if(event.data?.type==='designkit:read-clip') {
      const result=await chrome.runtime.sendMessage({type:'read'});
      if(result?.clip) window.postMessage({type:'designkit:incoming-clip',clip:result.clip},origin);
    }
    if(event.data?.type==='designkit:clip-done') await chrome.runtime.sendMessage({type:'done'});
  });
  window.postMessage({type:'designkit:clipper-ready'},origin);
}
