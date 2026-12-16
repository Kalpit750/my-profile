const operatorStatus=document.querySelector('#operator-status');
const orderRows=document.querySelector('#operator-orders');
const nextStatuses={'COD order requested':['Confirmed','Cancelled'],Confirmed:['Dispatched','Cancelled'],Dispatched:['Delivered']};
async function list(){
  try{
    const {orders}=await vskApi('/api/operator/store-orders');
    orderRows.innerHTML=orders.map(order=>`<article class="platform-panel"><h2>${vskEscape(order.name)} · ${vskEscape(order.id.slice(0,8))}</h2>
      <p>${vskEscape(order.status)} · ${vskRupees(order.subtotal)} items subtotal</p><p>${vskEscape(order.address)} · ${vskEscape(order.phone)}</p>
      <ul>${order.items.map(item=>`<li>${item.qty} × ${vskEscape(item.name)}</li>`).join('')}</ul>
      ${order.hasArtwork?`<a class="button button-secondary" href="/api/operator/store-orders/${vskEscape(order.id)}/artwork">Download artwork</a>`:''}
      ${nextStatuses[order.status]?`<form class="platform-form" data-order="${vskEscape(order.id)}">
      ${order.shipping===null&&order.status==='COD order requested'?'<label class="platform-field">Delivery charge (₹), required to confirm<input name="shipping" type="number" min="0" max="1000" step="0.01"></label>':''}
      <label class="platform-field">Update status<select name="status">${nextStatuses[order.status].map(value=>`<option>${value}</option>`).join('')}</select></label><button class="button button-primary">Update order</button></form>`:''}</article>`).join('')||'<p>No store orders yet.</p>';
  }catch(error){vskStatus(operatorStatus,error.message);}
}
orderRows.onsubmit=async event=>{
  event.preventDefault();
  const data=new FormData(event.target), cost=data.get('shipping'),button=event.target.querySelector('button');
  button.disabled=true;
  try{
    await vskApi('/api/operator/store-orders/'+event.target.dataset.order,{method:'PATCH',body:{status:data.get('status'),shipping:cost?Math.round(Number(cost)*100):null}});
    vskStatus(operatorStatus,'Order updated.');await list();
  }catch(error){vskStatus(operatorStatus,error.message);}
  finally{button.disabled=false;}
};
vskSession().then(list).catch(error=>vskStatus(operatorStatus,error.message));
