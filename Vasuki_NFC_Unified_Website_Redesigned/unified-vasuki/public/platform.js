const vskEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const vskRupees = paise => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,trailingZeroDisplay:'stripIfInteger'}).format(paise/100);
const vskId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
async function vskApi(path, options = {}) {
  const response = await fetch(path, {
    credentials:'same-origin',
    method:options.method||'GET',
    headers:options.body ? {'Content-Type':'application/json'} : undefined,
    body:options.body ? JSON.stringify(options.body) : undefined,
    signal:AbortSignal.timeout(12000)
  }).catch(error=>{throw new Error(error.name==='TimeoutError'?'The request timed out. Try again.':'Connection unavailable. Check that the local server is running.');});
  const data = await response.json().catch(()=>({}));
  if(!response.ok) throw Object.assign(new Error(data.message || 'Request failed. Try again.'),{status:response.status});
  return data;
}
function vskStatus(node,message){node.textContent=message;node.hidden=!message;}
async function vskSession(){
  try{return await vskApi('/api/me');}
  catch(error){
    if(error.status===401) location.href='/account.html?next='+encodeURIComponent(location.pathname+location.search);
    throw error;
  }
}
