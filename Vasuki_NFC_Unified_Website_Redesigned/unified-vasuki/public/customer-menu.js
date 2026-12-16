const find = id => document.getElementById(id);
const statusLine=find('customer-status');
const slug=location.pathname.split('/').filter(Boolean).at(-1);
const queryTable=new URLSearchParams(location.search).get('table');
const base='/api/restaurants/'+encodeURIComponent(slug);
const orderCart=[];
let data;
let category='';
let selectedItem;
let request;
let ticker;
let currentTicket;
const stageNames={queued:'Order received',preparing:'Preparing',ready:'Ready',closed:'Completed'};
function renderCustomerMenu(){
  const query=find('customer-search').value.trim().toLowerCase();
  find('customer-categories').innerHTML=[{id:'',name:'All'},...data.categories].map(item=>`<button class="button button-secondary" data-category="${vskEscape(item.id)}" aria-pressed="${item.id===category}">${vskEscape(item.name)}</button>`).join('');
  find('customer-items').innerHTML=data.items.filter(item=>(!category||item.category===category)&&item.name.toLowerCase().includes(query)).map(item=>
    `<article class="platform-card"><h3>${vskEscape(item.name)}</h3><span>${vskRupees(item.price)}</span>${item.description?`<p class="platform-muted">${vskEscape(item.description)}</p>`:''}<button class="button button-primary" type="button" data-item="${vskEscape(item.id)}" ${item.availability==='available'?'':'disabled'}>${item.availability==='available'?'Add item':'Sold out'}</button></article>`).join('')||'<p>No items match.</p>';
}
function renderCustomerCart(){
  find('customer-cart').innerHTML=orderCart.map((line,i)=>`<div class="platform-line"><span>${line.qty} × ${vskEscape(line.name)}<br><small>${vskEscape([...line.extras,line.note].filter(Boolean).join(' · '))}</small></span><strong>${vskRupees(line.unit*line.qty)}</strong>
  <div class="platform-actions"><button class="button button-secondary" type="button" data-minus="${i}" aria-label="Remove one ${vskEscape(line.name)}">−</button><button class="button button-secondary" type="button" data-plus="${i}" aria-label="Add one ${vskEscape(line.name)}">+</button></div></div>`).join('')||'<p>Your order is empty.</p>';
  find('customer-total').textContent='Total '+vskRupees(orderCart.reduce((sum,item)=>sum+item.unit*item.qty,0));
  find('customer-submit').disabled=!orderCart.length;
  find('customer-cart-link').textContent='View order ('+orderCart.reduce((total,item)=>total+item.qty,0)+')';
}
find('customer-search').oninput=renderCustomerMenu;
find('customer-categories').onclick=event=>{
  const item=event.target.closest('[data-category]');if(item){category=item.dataset.category;renderCustomerMenu();}
};
find('customer-items').onclick=event=>{
  const button=event.target.closest('[data-item]');if(!button)return;
  selectedItem=data.items.find(item=>item.id===button.dataset.item);
  find('customer-config').reset();
  find('customer-item-title').textContent=selectedItem.name;
  find('customer-options').innerHTML=selectedItem.addons.map((option,index)=>`<label class="platform-line"><span>${vskEscape(option.name)} · +${vskRupees(option.price)}</span><input type="checkbox" name="addons" value="${index}"></label>`).join('');
  updateItemPrice();
  find('customer-dialog').showModal();
};
function updateItemPrice(){
  if(!selectedItem)return;
  const selected=[...find('customer-config').querySelectorAll('input[name=addons]:checked')];
  const total=selected.reduce((sum,input)=>sum+selectedItem.addons[Number(input.value)].price,selectedItem.price);
  find('customer-item-price').textContent='Item total '+vskRupees(total);
}
find('customer-config').onchange=updateItemPrice;
find('cancel-config').onclick=()=>find('customer-dialog').close();
find('customer-config').onsubmit=event=>{
  event.preventDefault();
  if(orderCart.length>=20){vskStatus(statusLine,'Send the current batch before adding more items.');find('customer-dialog').close();return;}
  const form=new FormData(event.target), addons=form.getAll('addons').map(Number);
  const options=addons.map(index=>selectedItem.addons[index]);
  orderCart.push({id:selectedItem.id,name:selectedItem.name,qty:1,addons,note:form.get('note'),extras:options.map(option=>option.name),unit:selectedItem.price+options.reduce((sum,option)=>sum+option.price,0)});
  find('customer-dialog').close();renderCustomerCart();
};
find('customer-cart').onclick=event=>{
  const button=event.target.closest('[data-plus],[data-minus]');if(!button)return;
  const index=Number(button.dataset.plus??button.dataset.minus);
  const line=orderCart[index];
  if(button.hasAttribute('data-plus'))line.qty=Math.min(20,line.qty+1);
  else if(--line.qty===0)orderCart.splice(index,1);
  renderCustomerCart();
};
async function showTicket(){
  if(!currentTicket)return;
  try{
    const status=await vskApi('/api/guest-orders/'+currentTicket);
    find('ticket-label').textContent='Order #'+status.ticket;
    find('ticket-status').textContent=stageNames[status.status]||'Order received';
    if(status.status==='closed')clearInterval(ticker);
  }catch(error){vskStatus(statusLine,error.message);}
}
function track(token){
  currentTicket=token;sessionStorage.setItem('vsk-ticket-'+slug,token);
  find('customer-workspace').hidden=true;find('customer-cart-link').hidden=true;find('customer-tracker').hidden=false;
  clearInterval(ticker);ticker=setInterval(showTicket,4000);showTicket();
}
find('new-customer-order').onclick=()=>{
  currentTicket=undefined;clearInterval(ticker);sessionStorage.removeItem('vsk-ticket-'+slug);
  find('customer-tracker').hidden=true;find('customer-workspace').hidden=false;find('customer-cart-link').hidden=false;
};
find('customer-submit').onclick=async()=>{
  if(!orderCart.length)return;
  const submit=find('customer-submit');submit.disabled=true;
  const order={table:find('customer-table').value,items:orderCart,note:find('customer-note').value};
  const fingerprint=JSON.stringify(order);
  if(request?.fingerprint!==fingerprint)request={fingerprint,id:vskId()};
  try{
    const result=await vskApi(base+'/orders',{method:'POST',body:{...order,requestId:request.id}});
    orderCart.length=0;request=undefined;renderCustomerCart();
    vskStatus(statusLine,'Order sent to the kitchen.');track(result.token);
  }catch(error){vskStatus(statusLine,error.message);}
  finally{submit.disabled=!orderCart.length;}
};
(async()=>{
  try{
    data=await vskApi(base);
    find('customer-title').textContent=data.name+' · Menu';
    const tables=data.tables.map(table=>table.id);
    find('customer-table').innerHTML='<option value="takeaway">Takeaway</option>'+tables.map(id=>`<option value="${id}">Table ${id}</option>`).join('');
    if(tables.includes(queryTable)){find('customer-table').value=queryTable;find('customer-table').disabled=true;}
    renderCustomerMenu();renderCustomerCart();
    const existing=sessionStorage.getItem('vsk-ticket-'+slug);
    if(existing)track(existing);else {find('customer-workspace').hidden=false;find('customer-cart-link').hidden=false;}
  }catch(error){vskStatus(statusLine,error.message);}
})();
