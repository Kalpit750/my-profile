const lookup = id => document.getElementById(id);
const profileId = location.pathname.split('/').filter(Boolean).at(-1);
vskApi('/api/p/'+encodeURIComponent(profileId)).then(profile=>{
  lookup('profile-name').textContent=profile.name;lookup('profile-role').textContent=profile.headline;lookup('profile-bio').textContent=profile.bio;
  lookup('public-card').dataset.theme=profile.theme;
  if(profile.photo){lookup('profile-image').src=profile.photo;lookup('profile-image').hidden=false;}
  for(const [label,url] of [['Website',profile.website],['LinkedIn',profile.linkedin],['Instagram',profile.instagram],['Email',profile.email?'mailto:'+profile.email:''],['Call',profile.phone?'tel:'+profile.phone.replace(/[^+0-9]/g,''):''],['WhatsApp',profile.whatsapp?'https://wa.me/'+profile.whatsapp.replace(/[^0-9]/g,''):'']]){
    if(!url)continue;
    const link=document.createElement('a');link.textContent=label;link.href=url;link.className='button button-secondary';
    lookup('profile-links').append(link);
  }
  lookup('public-card').hidden=false;
}).catch(error=>vskStatus(lookup('public-status'),error.message));
