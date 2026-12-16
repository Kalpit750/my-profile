const form = document.querySelector('#profile-editor');
const fields = form.elements;
const profile = document.querySelector('.public-profile');
const linkList = document.querySelector('#preview-links');
const photo = document.querySelector('#preview-photo');
const photoStatus = document.querySelector('#photo-status');
const initials = document.querySelector('#preview-initials');
const allowedPhotoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
let savedPhoto = "";
let profileId;
let isPublished = false;
const managerStatus = document.querySelector("#profile-status");

function profileLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function updatePreview() {
  const name = fields.fullName.value.trim() || 'Your name';
  document.querySelector('#preview-name').textContent = name;
  document.querySelector('#preview-headline').textContent = fields.headline.value.trim();
  document.querySelector('#preview-bio').textContent = fields.bio.value.trim();
  initials.textContent = name.split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase();
  profile.dataset.profileTheme = fields.profileTheme.value;

  const visibleLinks = [];
  if (fields.showLinks.checked) {
    visibleLinks.push(['Website', profileLink(fields.website.value)]);
    visibleLinks.push(['LinkedIn', profileLink(fields.linkedin.value)]);
    visibleLinks.push(['Instagram', profileLink(fields.instagram.value)]);
  }
  if (fields.showEmail.checked && fields.email.validity.valid && fields.email.value) {
    visibleLinks.push(['Email', 'mailto:' + fields.email.value]);
  }
  linkList.replaceChildren();
  for (const [label, href] of visibleLinks) {
    if (!href) continue;
    const link = document.createElement('a');
    link.textContent = label;
    link.href = href;
    if (href.startsWith('http')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    linkList.append(link);
  }
}

function drawPhoto() {
  photo.hidden = !savedPhoto;
  initials.hidden = Boolean(savedPhoto);
  if (savedPhoto) photo.src = savedPhoto;
  else photo.removeAttribute('src');
}

function loadPhoto(file) {
  if (!file) return;
  if (!allowedPhotoTypes.has(file.type) || file.size > 420000) {
    photoStatus.textContent = 'Choose a supported image up to 420 KB.';
    fields.photo.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    savedPhoto = reader.result;
    drawPhoto();
    photoStatus.textContent = 'Photo ready. Save your profile.';
  };
  reader.onerror = () => { photoStatus.textContent = 'The photo could not be read.'; };
  reader.readAsDataURL(file);
}

const shareLink = () => location.origin + '/c/' + profileId;
function refreshShare() {
  const input = document.querySelector('.profile-url input');
  input.value = isPublished ? shareLink() : '';
  document.querySelector('[data-copy-profile]').disabled = !isPublished;
  document.querySelector('#write-card').disabled = !isPublished;
  const qr = document.querySelector('#profile-qr');
  qr.hidden = !isPublished;
  if (isPublished) qr.src = '/api/profile/qr';
  else qr.removeAttribute('src');
  document.querySelector('#qr-download').hidden = !isPublished;
  const preview = document.querySelector('#public-preview');
  preview.hidden = !isPublished;
  preview.href = shareLink();
}

fields.photo.addEventListener('change', () => loadPhoto(fields.photo.files[0]));
form.addEventListener('input', updatePreview);
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.querySelector('#save-profile');
  button.disabled = true;
  try {
    const profile = { name: fields.fullName.value, theme: fields.profileTheme.value, photo: savedPhoto };
    for (const key of ['headline','bio','email','website','linkedin','instagram','phone','whatsapp']) profile[key] = fields[key].value;
    for (const key of ['published','showEmail','showLinks','showPhone']) profile[key] = fields[key].checked;
    const result = await vskApi('/api/profile', {method:'PUT',body:profile});
    isPublished = result.profile.published;
    refreshShare();vskStatus(managerStatus, 'Profile saved.');
  } catch (error) { vskStatus(managerStatus,error.message); }
  finally { button.disabled = false; }
});

const copyStatus = document.querySelector('#copy-status');
document.querySelector('[data-copy-profile]').onclick = async () => {
  if (!isPublished) return;
  const input = document.querySelector('.profile-url input');
  try {await navigator.clipboard.writeText(input.value);copyStatus.textContent='Profile link copied.';}
  catch {input.focus();input.select();copyStatus.textContent='Copy the selected link.';}
};
document.querySelector('#write-card').onclick = async event => {
  if (!isPublished) return;
  if (typeof NDEFReader === 'undefined') {
    copyStatus.textContent = 'NFC writing is unavailable in this browser. Copy the profile link to use with your NFC writer.';
    return;
  }
  const control=event.currentTarget, abort=new AbortController();
  control.disabled=true;
  const timer=setTimeout(()=>abort.abort(),20000);
  try{
    copyStatus.textContent='Hold a writable NFC card near your device.';
    await new NDEFReader().write({records:[{recordType:'url',data:shareLink()}]},{signal:abort.signal});
    copyStatus.textContent='Profile link written to the card.';
  }catch(error){copyStatus.textContent=error.name==='AbortError'?'No NFC card was written. Try again.':'The card could not be written. Check NFC access and make sure the card is writable.';}
  finally{clearTimeout(timer);control.disabled=false;}
};
async function showConnections(){
  const {connections}=await vskApi('/api/connections');
  document.querySelector('#connections').innerHTML=connections.map(link=>`<div class="platform-line"><span>${vskEscape(link.name)} · ${link.accepted?'Connected':link.recipient===profileId?'Incoming invite':'Invite sent'}</span><div class="platform-actions">
    ${!link.accepted&&link.recipient===profileId?`<button class="button button-secondary" type="button" data-accept="${vskEscape(link.profileId)}">Accept</button>`:''}
    <button class="button button-secondary" type="button" data-disconnect="${vskEscape(link.profileId)}">Remove</button></div></div>`).join('')||'<p>No connections yet.</p>';
}
document.querySelector('#connect-profile').onclick=async()=>{
  const entered=document.querySelector('#connect-url').value.trim(), id=entered.match(/(?:^|\/c\/)([a-f0-9]{32})\/?(?:[?#].*)?$/)?.[1];
  try{await vskApi('/api/connections',{method:'POST',body:{action:'invite',id}});await showConnections();vskStatus(managerStatus,'Connection invitation sent.');}
  catch(error){vskStatus(managerStatus,error.message);}
};
document.querySelector('#connections').onclick=async event=>{
  const button=event.target.closest('[data-accept],[data-disconnect]');if(!button)return;
  try{await vskApi('/api/connections',{method:'POST',body:{action:button.dataset.accept?'accept':'remove',id:button.dataset.accept||button.dataset.disconnect}});await showConnections();}
  catch(error){vskStatus(managerStatus,error.message);}
};
function showTrial(ends) {
  const text=document.querySelector('#theme-trial-status'),button=document.querySelector('#theme-trial');
  button.hidden=Boolean(ends);
  text.textContent=ends ? ends>Date.now() ? 'Premium theme trial ends '+new Date(ends).toLocaleDateString('en-IN')+'.' : 'Premium theme trial ended.' : 'Try the Midnight theme for seven days.';
}
document.querySelector('#theme-trial').onclick=async()=>{
  try{const result=await vskApi('/api/profile/theme-trial',{method:'POST'});showTrial(result.trialEnds);}
  catch(error){vskStatus(managerStatus,error.message);}
};
async function refreshCards() {
  const {cards}=await vskApi('/api/profile');
  document.querySelector('#linked-cards').textContent=cards.length ? cards.map(card=>card.label).join(' · ') : 'No cards linked.';
}
document.querySelector('#claim-card').onclick=async()=>{
  try{await vskApi('/api/cards/claim',{method:'POST',body:{code:document.querySelector('#activation-code').value}});document.querySelector('#activation-code').value='';await refreshCards();vskStatus(managerStatus,'Card linked.');}
  catch(error){vskStatus(managerStatus,error.message);}
};
document.querySelector('#issue-card').onclick=async()=>{
  try{const {code}=await vskApi('/api/cards/issue',{method:'POST',body:{label:document.querySelector('#card-label').value}});document.querySelector('#issued-code').textContent=code;}
  catch(error){vskStatus(managerStatus,error.message);}
};
(async()=>{
  try{
    const user=await vskSession();
    document.querySelector('#card-operator').hidden=!user.cardOperator;
    const result=await vskApi('/api/profile');
    profileId=result.id;showTrial(result.trialEnds);
    const current=result.profile;
    for(const key of ['headline','bio','email','website','linkedin','instagram','phone','whatsapp'])fields[key].value=current[key]||'';
    for(const key of ['published','showEmail','showLinks','showPhone'])fields[key].checked=current[key];
    fields.fullName.value=current.name;fields.profileTheme.value=current.theme;
    savedPhoto=current.photo;isPublished=current.published;
    document.querySelector('#activation-code').value=new URLSearchParams(location.search).get('claim')||'';
    drawPhoto();refreshShare();updatePreview();
    form.hidden=false;document.querySelector('#save-profile').disabled=false;
    await Promise.all([refreshCards(),showConnections()]);
  }catch(error){vskStatus(managerStatus,error.message);}
})();

const profileSections = document.querySelectorAll('.manager-nav a');
function showCurrentSection() {
  const current = location.hash || '#profile-details';
  for (const anchor of profileSections) {
    if (anchor.hash === current) anchor.setAttribute('aria-current', 'location');
    else anchor.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', showCurrentSection);
showCurrentSection();
