const byId = id => document.getElementById(id);
const storeStatus = byId('store-status');
const shopCart = new Map();
const checkout = byId('store-checkout');
let catalogue = [];
let priorRequest;
let history = [];
let signedIn = false;
let categoryFilter = "all";

function showProducts() {
  const query = byId('product-search').value.trim().toLowerCase();
  const sort = byId('store-sort').value;
  const options = catalogue.filter(item => {
    const category = /(?:pvc|metal|wood)-/.test(item.id) ? 'cards' : 'accessories';
    return item.name.toLowerCase().includes(query) && (categoryFilter === 'all' || categoryFilter === category);
  });
  if (sort) options.sort((a,b) => sort === 'low' ? a.price - b.price : b.price - a.price);
  byId('store-products').innerHTML = options.map(item=>
    `<article class="platform-card"><img src="/assets/${vskEscape(item.img)}" alt=""><h3>${vskEscape(item.name)}</h3><span>${vskRupees(item.price)} per unit</span>
    <span class="platform-muted">Minimum ${item.min}${item.bulk?' · '+item.threshold+'+ at '+vskRupees(item.bulk):''}</span>
    <button class="button button-primary" data-product="${vskEscape(item.id)}" type="button" aria-label="Add ${vskEscape(item.name)}">Add to cart</button></article>`).join('')
    || '<p>No products match.</p>';
}
function renderCart(){
  const rows=catalogue.filter(product=>shopCart.has(product.id));
  byId('jump-to-cart').textContent = 'View cart (' + rows.reduce((sum, item) => sum + shopCart.get(item.id), 0) + ')';
  try { sessionStorage.setItem('vsk-shop-cart', JSON.stringify([...shopCart])); } catch {}
  byId('store-cart').innerHTML=rows.map(product=>{
    const qty=shopCart.get(product.id), price=product.bulk && qty>=product.threshold?product.bulk:product.price;
    return `<div class="platform-line"><strong>${vskEscape(product.name)}</strong><span>${vskRupees(price*qty)}</span><label class="platform-field">Quantity<input aria-label="Quantity for ${vskEscape(product.name)}" data-qty="${product.id}" type="number" min="${product.min}" max="5000" value="${qty}"></label><button class="button button-secondary" data-remove="${product.id}" type="button">Remove</button></div>`;
  }).join('') || '<p>Your cart is empty.</p>';
  const subtotal=rows.reduce((sum,product)=>{
    const qty=shopCart.get(product.id),price=product.bulk&&qty>=product.threshold?product.bulk:product.price;
    return sum+price*qty;
  },0);
  byId('store-total').textContent=rows.length ? 'Items '+vskRupees(subtotal)+' · '+(subtotal>=100000?'Free delivery':'Delivery charge to be confirmed') : '';
  checkout.hidden=!rows.length;
  const custom=rows.some(product=>product.id.endsWith('-custom'));
  byId('artwork-row').hidden=!custom;
  checkout.elements.artwork.required=custom;
  if(!custom) checkout.elements.artwork.value='';
}
async function loadHistory(){
  if(!signedIn) return;
  const data=await vskApi('/api/store/orders');
  history=data.orders;
  byId('store-history').hidden=false;
  byId('store-orders').innerHTML=history.map(order=>`<div class="platform-line"><span>${vskEscape(order.id.slice(0,8))} · ${vskEscape(order.status)} · Items ${vskRupees(order.subtotal)}</span><button type="button" data-receipt="${vskEscape(order.id)}" class="button button-secondary">View receipt</button></div>`).join('') || '<p>No orders yet.</p>';
}
byId('product-search').oninput=showProducts;
byId('store-sort').onchange=showProducts;
document.querySelector('.catalogue-categories').onclick=event=>{
  const selected=event.target.closest('[data-store-filter]');
  if(!selected)return;
  categoryFilter=selected.dataset.storeFilter;
  for(const button of document.querySelectorAll('[data-store-filter]'))button.setAttribute('aria-pressed', String(button===selected));
  showProducts();
};
byId('store-products').onclick=event=>{
  const button=event.target.closest('[data-product]'); if(!button)return;
  const product=catalogue.find(item=>item.id===button.dataset.product);
  shopCart.set(product.id,Math.min(5000,(shopCart.get(product.id)||0)+product.min));
  renderCart();
  vskStatus(storeStatus,product.name+' added to cart.');
};
byId('store-cart').onchange=event=>{
  const id=event.target.dataset.qty;
  if(!id)return;
  const item=catalogue.find(product=>product.id===id);
  shopCart.set(id,Math.min(5000,Math.max(item.min,Math.trunc(Number(event.target.value)||item.min))));
  renderCart();
};
byId('store-cart').onclick=event=>{
  const id=event.target.closest('[data-remove]')?.dataset.remove;
  if(id){shopCart.delete(id);renderCart();}
};
function readArtwork(file){
  if(!file)return Promise.resolve('');
  if(file.size>1750000)return Promise.reject(new Error('Artwork must be 1.75 MB or less.'));
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('The artwork could not be read.'));
    reader.readAsDataURL(file);
  });
}
checkout.onsubmit=async event=>{
  event.preventDefault();
  if(!signedIn){
    location.href='/account.html?next=/shop.html';
    return;
  }
  const button=checkout.querySelector('button');
  button.disabled=true;
  try{
    const data=new FormData(checkout);
    const order={items:[...shopCart].map(([id,qty])=>({id,qty})),address:data.get('address'),phone:data.get('phone'),artwork:await readArtwork(data.get('artwork').size?data.get('artwork'):null)};
    const fingerprint=JSON.stringify(order);
    if(priorRequest?.fingerprint!==fingerprint) priorRequest={fingerprint,id:vskId()};
    await vskApi('/api/store/orders',{method:'POST',body:{...order,requestId:priorRequest.id}});
    priorRequest=undefined;shopCart.clear();checkout.reset();renderCart();
    vskStatus(storeStatus,'COD order request recorded.');
    await loadHistory();
  }catch(error){vskStatus(storeStatus,error.message);}
  finally{button.disabled=false;}
};
byId('store-orders').onclick=event=>{
  const order=history.find(item=>item.id===event.target.closest('[data-receipt]')?.dataset.receipt);
  if(!order)return;
  byId('store-receipt-content').innerHTML=`<p>Order ${vskEscape(order.id)}</p><p>${vskEscape(order.name)}</p>${order.items.map(item=>`<div class="platform-line"><span>${item.qty} × ${vskEscape(item.name)}</span><strong>${vskRupees(item.unit*item.qty)}</strong></div>`).join('')}
    <p>Items subtotal ${vskRupees(order.subtotal)}</p><p>${order.shipping===0?'Free delivery':order.shipping===null?'Delivery charge to be confirmed':'Delivery '+vskRupees(order.shipping)}</p>${order.total===null?'':`<p>Total ${vskRupees(order.total)}</p>`}<p>Cash on delivery · ${vskEscape(order.status)}</p>`;
  byId('store-receipt').showModal();
};
byId('print-receipt').onclick=()=>{document.body.classList.add('print-store-receipt');window.print();};
window.addEventListener('afterprint',()=>document.body.classList.remove('print-store-receipt'));
(async()=>{
  try{
    const data=await vskApi('/api/store/products');catalogue=data.products;
    try {
      const stored=JSON.parse(sessionStorage.getItem('vsk-shop-cart')||'[]');
      for(const [id,qty] of stored){
        const item=catalogue.find(product=>product.id===id);
        if(item && Number.isInteger(qty) && qty>=item.min && qty<=5000)shopCart.set(id,qty);
      }
    } catch {}
    showProducts();renderCart();
    try{await vskApi('/api/me');signedIn=true;}catch(error){if(error.status!==401)throw error;}
    await loadHistory();
  }catch(error){vskStatus(storeStatus,error.message);}
})();
