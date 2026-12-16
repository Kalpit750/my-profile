const el = id => document.getElementById(id);
const moneyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger'
});
const currency = paise => moneyFormatter.format(paise / 100);
const dateFormatter = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const html = value => String(value).replace(/[&<>"']/g, char => escaped[char]);
const findMenu = id => state.menu.find(item => item.id === id);
const categoryName = id => state.categories.find(item => item.id === id)?.name || 'Uncategorised';
const orderFor = id => state.orders[id] ?? { draft: [], tickets: [], note: '' };
const ensureOrder = id => state.orders[id] ??= { draft: [], tickets: [], note: '' };
const labelFor = id => id.startsWith('T-') ? 'Takeaway ' + id.slice(2) : 'Table ' + id;
const linesTotal = lines => lines.reduce((sum, line) => sum + line.unit * line.qty, 0);
const orderLines = order => order.tickets.flatMap(ticket => ticket.lines);
const canClose = order => !order.draft.length && order.tickets.length > 0 && order.tickets.every(ticket => ticket.stage === 'ready');
const controls = ['data-table', 'data-filter', 'data-add', 'data-plus', 'data-minus', 'data-ticket', 'data-edit-item', 'data-edit-category', 'data-stock'];
let state;
let activeOrder = '01';
let floorFilter = 'all';
let filterCategory = '';
let categoryInEdit;
let itemInEdit;
let itemForOrder;
let orderInReview;
let storageProblem = '';

function notice(text) {
  const messages = [text, storageProblem].filter(Boolean).join(' ');
  el('pos-notice').textContent = messages;
  el('pos-notice').hidden = !messages;
}

let revision;
let remoteSlug;
let accessRole;
let pending=0;
let generation=0;
let saveChain=Promise.resolve();

async function refreshRemote(force=false) {
  if (pending && !force) return;
  const response=await vskApi('/api/restaurant');
  if ((!pending || force) && (force || response.revision!==revision || response.role!==accessRole || response.slug!==remoteSlug)) {
    const roleChanged=accessRole && accessRole!==response.role;
    revision=response.revision;state=response.state;remoteSlug=response.slug;accessRole=response.role;
    if(roleChanged){location.reload();return;}
    if ((activeOrder.startsWith('T-')&&!state.orders[activeOrder]) || (!activeOrder.startsWith('T-')&&!state.tables.some(table=>table.id===activeOrder))) activeOrder=state.tables[0].id;
    render();
  }
}

function save(text, refresh=true) {
  const copy=structuredClone(state), version=generation;
  pending++;
  if(refresh)render();
  saveChain=saveChain.then(async()=>{
    if(version!==generation){pending--;return;}
    try{
      const response=await vskApi('/api/restaurant',{method:'PUT',body:{revision,state:copy}});
      revision=response.revision;storageProblem='';notice(text);
    }catch(error){
      generation++;
      if(error.status===401){location.href='/account.html?next=/restaurant.html';return;}
      storageProblem=error.message;
      try{await refreshRemote(true);}
      catch{storageProblem+=' Refresh before entering another order.';}
      notice('');
    }finally{pending--;}
  }).catch(error=>notice(error.message));
}
function tableStatus(order) {
  if (order.tickets.some(ticket => ticket.stage !== 'ready')) return ['kitchen', 'In kitchen'];
  if (order.draft.length) return ['draft', 'Draft order'];
  if (canClose(order)) return ['ready', 'Ready to bill'];
  return ['free', 'Available'];
}

function badge(status, text) {
  return `<span class="status-label status-${html(status)}">${html(text)}</span>`;
}

function tableButton(id, seats) {
  const [status, label] = tableStatus(orderFor(id));
  return `<button class="table-tile" type="button" data-table="${html(id)}" aria-pressed="${id === activeOrder}">
    <strong>${html(labelFor(id))}</strong>${seats ? `<span class="table-seats">${seats} seats</span>` : ''}
    ${badge(status, id.startsWith('T-') && status === 'free' ? 'New order' : label)}</button>`;
}

function renderFloor() {
  const tableCount = state.tables.filter(table => tableStatus(orderFor(table.id))[0] !== 'free').length;
  el('floor-count').textContent = tableCount + ' of ' + state.tables.length + ' tables open';
  const visible = state.tables.filter(table => {
    const isFree = tableStatus(orderFor(table.id))[0] === 'free';
    return floorFilter === 'all' || (floorFilter === 'free' ? isFree : !isFree);
  });
  el('floor-plan').innerHTML = [...new Set(visible.map(table => table.zone))].map(zone =>
    `<section class="table-zone"><h3>${html(zone)}</h3><div class="table-grid">${visible.filter(table => table.zone === zone)
      .map(table => tableButton(table.id, table.seats)).join('')}</div></section>`).join('') || '<p class="empty-state">No tables match this filter.</p>';
  const takeaway = Object.keys(state.orders).filter(id => id.startsWith('T-'));
  el('takeaway-orders').innerHTML = takeaway.map(id => tableButton(id)).join('') || '<p class="empty-state">No open takeaway orders.</p>';
}

function renderMenu() {
  el('menu-filters').innerHTML = [{ id: '', name: 'All' }, ...state.categories].map(category =>
    `<button type="button" class="button button-secondary" data-filter="${html(category.id)}" aria-pressed="${category.id === filterCategory}">${html(category.name)}</button>`).join('');
  const search = el('menu-search').value.trim().toLowerCase();
  const filtered = state.menu.filter(item => item.availability !== 'hidden' && (!filterCategory || item.category === filterCategory) &&
    (item.name + ' ' + categoryName(item.category) + ' ' + item.description).toLowerCase().includes(search));
  el('menu-grid').innerHTML = filtered.map(item => {
    const available = item.availability === 'available';
    return `<button class="menu-item" type="button" data-add="${html(item.id)}" ${available ? '' : 'disabled'} aria-label="Add ${html(item.name)}">
      <span class="item-category">${html(categoryName(item.category))}</span><strong>${html(item.name)}</strong>
      ${item.description ? `<span class="item-category">${html(item.description)}</span>` : ''}
      <span class="menu-item-footer"><span>${currency(item.price)}</span>${available ? '<span class="add-mark" aria-hidden="true">+</span>' : badge('draft', 'Sold out')}</span>
    </button>`;
  }).join('') || '<p class="empty-state">No menu items match.</p>';
}

function lineDetail(line) {
  const detail = [...line.extras, line.note].filter(Boolean).join(' · ');
  return detail ? `<span class="line-detail">${html(detail)}</span>` : '';
}

function renderOrder() {
  const order = orderFor(activeOrder);
  const [status, label] = tableStatus(order);
  const blocked = order.draft.some(line => findMenu(line.itemId)?.availability !== 'available');
  el('order-title').textContent = labelFor(activeOrder) + (activeOrder.startsWith('T-') ? '' : ' order');
  el('order-status').textContent = label;
  el('order-status').className = 'status-label status-' + status;
  el('order-lines').innerHTML = order.draft.length ? '<h3>Unsent items</h3>' + order.draft.map((line, index) => {
    const available = findMenu(line.itemId)?.availability === 'available';
    return `<div class="order-line"><div><strong>${html(line.name)}</strong>${lineDetail(line)}
      <span class="line-detail">${currency(line.qty * line.unit)}${available ? '' : ' · Unavailable'}</span></div>
      <div class="quantity"><button type="button" data-minus="${index}" aria-label="Remove one ${html(line.name)}">−</button><span>${line.qty}</span>
      <button type="button" data-plus="${index}" aria-label="Add one ${html(line.name)}" ${!available || line.qty >= 99 ? 'disabled' : ''}>+</button></div></div>`;
  }).join('') : '<p class="empty-state">' + (order.tickets.length ? 'All items sent to the kitchen.' : 'Choose a menu item to start this order.') + '</p>';
  el('order-tickets').innerHTML = order.tickets.map(ticket =>
    `<div class="order-line"><div><strong>KOT #${html(ticket.id)}</strong><span>${currency(linesTotal(ticket.lines))}</span></div>
    ${badge(ticket.stage, STAGES[ticket.stage].label)}</div>`).join('');
  if (document.activeElement !== el('kitchen-note')) el('kitchen-note').value = order.note;
  const lines = [...order.draft, ...orderLines(order)];
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  el('jump-order').textContent = count ? 'View order (' + count + ')' : 'View order';
  el('order-total').textContent = currency(linesTotal(lines));
  el('send-ticket').disabled = !order.draft.length || blocked;
  el('open-bill').disabled = !canClose(order);
  el('discard-takeaway').hidden = !activeOrder.startsWith('T-') || Boolean(order.draft.length || order.tickets.length);
  el('bill-hint').textContent = blocked ? 'Remove unavailable items before sending the ticket.' :
    (order.tickets.length && !canClose(order) ? 'Send remaining items and mark all tickets ready to close the bill.' : '');
}

function renderKitchen() {
  const tickets = Object.entries(state.orders).flatMap(([key, order]) => order.tickets.map(ticket => ({ ...ticket, key })));
  const active = tickets.filter(ticket => ticket.stage !== 'ready').length;
  el('kitchen-count').hidden = !active;
  el('kitchen-count').textContent = active;
  el('kitchen-board').innerHTML = Object.entries(STAGES).map(([stage, details]) => {
    const matching = tickets.filter(ticket => ticket.stage === stage);
    return `<section class="kitchen-column"><h3>${details.label} <span class="pos-counter">${matching.length}</span></h3>
      ${matching.map(ticket => `<article class="kitchen-ticket"><div class="ticket-heading"><strong>${html(labelFor(ticket.key))}</strong><span>KOT #${html(ticket.id)}</span></div>
      <ul>${ticket.lines.map(line => `<li>${html(line.qty)} × ${html(line.name)}${lineDetail(line)}</li>`).join('')}</ul>
      ${ticket.note ? `<p class="kitchen-note">Kitchen note: ${html(ticket.note)}</p>` : ''}
      ${details.next ? `<button type="button" class="button button-primary" data-ticket="${html(ticket.id)}" data-source="${html(ticket.key)}">${details.action}</button>` : ''}
      </article>`).join('') || '<p class="empty-state">No tickets</p>'}</section>`;
  }).join('');
}

function renderBills() {
  el('closed-total').textContent = currency(state.closed.reduce((sum, bill) => sum + bill.total, 0));
  el('bill-history').innerHTML = [...state.closed].reverse().map(bill =>
    `<div class="order-line bill-history-row"><div><strong>Bill #${html(bill.id)} · ${html(bill.label)}</strong>
    <span>${html(dateFormatter.format(bill.time))}${bill.payment ? ' · ' + html(bill.payment) : ''}</span></div>
    <div class="bill-summary-actions"><strong>${currency(bill.total)}</strong><button type="button" class="button button-secondary" data-receipt="${html(bill.id)}">View bill</button></div></div>`).join('')
    || '<p class="empty-state">Closed bills appear here.</p>';
}

function renderAdmin() {
  el('category-list').innerHTML = state.categories.map(category =>
    `<button class="button button-secondary" type="button" data-edit-category="${html(category.id)}">${html(category.name)} · Edit</button>`).join('');
  const query = el('admin-search').value.trim().toLowerCase();
  el('menu-admin-list').innerHTML = state.menu.filter(item => (item.name + ' ' + categoryName(item.category)).toLowerCase().includes(query))
    .map(item => `<div class="order-line admin-row"><div><strong>${html(item.name)}</strong>
      <span>${html(categoryName(item.category))} · ${currency(item.price)} · ${html(AVAILABILITY[item.availability])}</span></div>
      <div class="admin-actions"><button class="button button-secondary" type="button" data-edit-item="${html(item.id)}" aria-label="Edit ${html(item.name)}">Edit</button>
      ${item.availability !== 'hidden' ? `<button type="button" class="button button-secondary" data-stock="${html(item.id)}" aria-label="${item.availability === 'available' ? 'Mark sold out' : 'Mark available'}: ${html(item.name)}">${item.availability === 'available' ? 'Mark sold out' : 'Mark available'}</button>` : ''}</div></div>`)
    .join('') || '<p class="empty-state">No matching menu items.</p>';
}

function render() {
  const focused = document.activeElement;
  const selector = controls.find(key => focused?.hasAttribute(key));
  const value = selector && focused.getAttribute(selector);
  renderFloor();
  renderMenu();
  renderOrder();
  renderKitchen();
  renderBills();
  renderAdmin();
  if (selector && !focused.isConnected) {
    const replacement = [...document.querySelectorAll('[' + selector + ']')].find(node => node.getAttribute(selector) === value);
    if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
  }
}

function showView(name) {
  for (const button of document.querySelectorAll('[data-view]')) {
    const selected = button.dataset.view === name;
    button.setAttribute('aria-pressed', String(selected));
    el(button.getAttribute('aria-controls')).hidden = !selected;
  }
}

function formError(id, text = '') {
  el(id).textContent = text;
  el(id).hidden = !text;
}

function priceFrom(input) {
  const value = input.trim();
  return /^(?:\d+|\d*\.\d{1,2})$/.test(value) ? Math.round(Number(value) * 100) : NaN;
}

function openCategory(id) {
  categoryInEdit = id;
  const category = state.categories.find(item => item.id === id);
  el('category-edit-title').textContent = category ? 'Edit category' : 'Add category';
  el('category-form').elements.name.value = category?.name ?? '';
  formError('category-error');
  el('category-dialog').showModal();
}

function addOptionRow(option = { name: '', price: 0 }) {
  const wrapper = document.createElement('div');
  wrapper.className = 'addon-row';
  wrapper.innerHTML = `<label class="pos-field">Option name <input name="addon-name" required maxlength="40" value="${html(option.name)}"></label>
    <label class="pos-field">Extra price (₹) <input name="addon-price" type="number" required min="0" max="99999" step="0.01" value="${option.price / 100}"></label>
    <button type="button" class="button button-secondary" data-remove-option aria-label="Remove option">Remove</button>`;
  el('addon-fields').appendChild(wrapper);
  return wrapper.querySelector('input');
}

function openItem(id) {
  itemInEdit = id;
  const item = findMenu(id);
  const form = el('item-form');
  form.reset();
  form.elements.category.innerHTML = state.categories.map(entry => `<option value="${html(entry.id)}">${html(entry.name)}</option>`).join('');
  el('item-edit-title').textContent = item ? 'Edit menu item' : 'Add menu item';
  el('addon-fields').replaceChildren();
  if (item) {
    form.elements.name.value = item.name;
    form.elements.description.value = item.description;
    form.elements.category.value = item.category;
    form.elements.price.value = item.price / 100;
    form.elements.availability.value = item.availability;
    item.addons.forEach(addOptionRow);
  }
  formError('item-error');
  el('item-dialog').showModal();
}

function openOrderItem(id) {
  const item = findMenu(id);
  if (item?.availability !== 'available') return;
  itemForOrder = item;
  el('order-item-title').textContent = 'Add ' + item.name + ' · ' + currency(item.price);
  el('order-item-form').reset();
  const checks = item.addons.map((option, index) => `<label class="option-check"><input type="checkbox" name="addon" value="${index}"> ${html(option.name)} · +${currency(option.price)}</label>`).join('');
  el('order-item-options').innerHTML = checks ? '<fieldset class="option-editor"><legend>Add-ons</legend>' + checks + '</fieldset>' : '';
  formError('order-item-error');
  el('order-item-dialog').showModal();
}

function changeQuantity(index, delta) {
  const order = orderFor(activeOrder);
  const line = order.draft[index];
  if (!line || (delta > 0 && (line.qty >= 99 || findMenu(line.itemId)?.availability !== 'available'))) return;
  line.qty += delta;
  if (line.qty === 0) order.draft.splice(index, 1);
  save('');
}

function billLines(lines, total) {
  return lines.map(line => `<div class="order-line"><div><strong>${html(line.qty)} × ${html(line.name)}</strong>${lineDetail(line)}</div><strong>${currency(line.qty * line.unit)}</strong></div>`).join('')
    + `<div class="order-total"><strong>Total</strong><strong>${currency(total)}</strong></div>`;
}

function addTakeaway() {
  activeOrder = 'T-' + String(state.nextTakeaway++).padStart(2, '0');
  ensureOrder(activeOrder);
  save(labelFor(activeOrder) + ' opened.');
  el('menu-title').focus();
}

function sendTicket() {
  const order = orderFor(activeOrder);
  if (!order.draft.length || order.draft.some(line => findMenu(line.itemId)?.availability !== 'available')) return;
  const id = state.nextTicket++;
  order.tickets.push({ id, stage: 'queued', lines: order.draft, note: el('kitchen-note').value.trim() });
  order.note = '';
  order.draft = [];
  save('KOT #' + id + ' sent to kitchen.');
  el('order-title').focus({ preventScroll: true });
}

function reviewBill() {
  const order = orderFor(activeOrder);
  if (!canClose(order)) return;
  orderInReview = { key: activeOrder, snapshot: JSON.stringify(order) };
  el('bill-title').textContent = labelFor(activeOrder) + ' bill';
  const lines = orderLines(order);
  el('bill-summary').innerHTML = billLines(lines, linesTotal(lines));
  el('payment-method').value = 'Cash';
  el('bill-dialog').showModal();
}

function closeBill() {
  if (!orderInReview) return;
  const { key, snapshot: reviewed } = orderInReview;
  const order = orderFor(key);
  const payment = el('payment-method').value;
  if (!canClose(order) || JSON.stringify(order) !== reviewed || !PAYMENTS.includes(payment)) {
    el('bill-dialog').close();
    notice('This order changed. Review the updated bill before closing it.');
    return;
  }
  const lines = orderLines(order);
  const bill = { id: state.nextBill++, label: labelFor(key), total: linesTotal(lines), time: Date.now(), payment, lines };
  state.closed.push(bill);
  delete state.orders[key];
  if (activeOrder === key && key.startsWith('T-')) activeOrder = state.tables[0].id;
  el('bill-dialog').close();
  save('Bill #' + bill.id + ' closed · ' + payment + '.');
  el('order-title').focus({ preventScroll: true });
}

document.querySelector('.pos-nav').addEventListener('click', event => {
  const target = event.target.closest('[data-view]');
  if (target) showView(target.dataset.view);
});
for (const id of ['floor-plan', 'takeaway-orders']) {
  el(id).addEventListener('click', event => {
    const button = event.target.closest('[data-table]');
    if (!button) return;
    activeOrder = button.dataset.table;
    render();
    if (window.matchMedia('(max-width: 760px)').matches) el('menu-title').focus();
  });
}
for (const id of ['menu-search', 'admin-search']) {
  el(id).addEventListener('input', id === 'menu-search' ? renderMenu : renderAdmin);
}
el('floor-filters').addEventListener('click', event => {
  const selected=event.target.closest('[data-floor-filter]');
  if(!selected)return;
  floorFilter=selected.dataset.floorFilter;
  for(const button of el('floor-filters').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button===selected));
  renderFloor();
});
el('new-takeaway').addEventListener('click', addTakeaway);
el('discard-takeaway').addEventListener('click', () => {
  const order = orderFor(activeOrder);
  if (!activeOrder.startsWith('T-') || order.draft.length || order.tickets.length) return;
  delete state.orders[activeOrder];
  activeOrder = state.tables[0].id;
  save('Empty takeaway order removed.');
  el('new-takeaway').focus();
});

el('menu-filters').addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  filterCategory = button.dataset.filter;
  render();
});
el('menu-grid').addEventListener('click', event => {
  const button = event.target.closest('[data-add]');
  if (button) openOrderItem(button.dataset.add);
});
el('order-item-form').addEventListener('submit', event => {
  event.preventDefault();
  const item = findMenu(itemForOrder?.id);
  if (!item || item.availability !== 'available' || JSON.stringify(item) !== JSON.stringify(itemForOrder)) {
    formError('order-item-error', 'This menu item changed. Reopen it to see the latest options and price.');
    return;
  }
  const data = new FormData(event.target);
  const options = data.getAll('addon').map(index => item.addons[Number(index)]).filter(Boolean);
  const line = snapshot(item, options, data.get('note').trim());
  const order = ensureOrder(activeOrder);
  const existing = order.draft.find(entry => entry.itemId === line.itemId && entry.name === line.name && entry.unit === line.unit &&
    entry.note === line.note && JSON.stringify(entry.extras) === JSON.stringify(line.extras) && entry.qty < 99);
  if (existing) existing.qty++;
  else order.draft.push(line);
  el('order-item-dialog').close();
  save(line.name + ' added to ' + labelFor(activeOrder) + '.');
});
el('order-lines').addEventListener('click', event => {
  const button = event.target.closest('[data-minus], [data-plus]');
  if (button) changeQuantity(Number(button.dataset.minus ?? button.dataset.plus), button.hasAttribute('data-minus') ? -1 : 1);
});
el('kitchen-note').addEventListener('change', event => {
  const order = state.orders[activeOrder];
  if (!order) return;
  order.note = event.target.value.trim();
  save('', false);
});
el('send-ticket').addEventListener('click', sendTicket);
el('open-bill').addEventListener('click', reviewBill);
el('cancel-bill').addEventListener('click', () => el('bill-dialog').close());
el('close-bill').addEventListener('click', closeBill);

el('kitchen-board').addEventListener('click', event => {
  const button = event.target.closest('[data-ticket]');
  if (!button) return;
  const ticket = orderFor(button.dataset.source).tickets.find(entry => entry.id === Number(button.dataset.ticket));
  if (!ticket || !STAGES[ticket.stage].next) return;
  ticket.stage = STAGES[ticket.stage].next;
  save('KOT #' + ticket.id + ' · ' + STAGES[ticket.stage].label);
  if (ticket.stage === 'ready') document.querySelector('[data-view="kitchen"]').focus({ preventScroll: true });
});
el('bill-history').addEventListener('click', event => {
  const button = event.target.closest('[data-receipt]');
  if (!button) return;
  const bill = state.closed.find(entry => entry.id === Number(button.dataset.receipt));
  if (!bill) return;
  el('receipt-title').textContent = 'Bill #' + bill.id + ' · ' + bill.label;
  el('receipt-summary').innerHTML = billLines(bill.lines, bill.total) +
    (bill.payment ? `<p class="pos-muted">Recorded payment: ${html(bill.payment)}</p>` : '<p class="pos-muted">This bill was created in the earlier demo.</p>');
  el('receipt-dialog').showModal();
});

el('new-category').addEventListener('click', () => openCategory());
el('category-list').addEventListener('click', event => {
  const button = event.target.closest('[data-edit-category]');
  if (button) openCategory(button.dataset.editCategory);
});
el('category-form').addEventListener('submit', event => {
  event.preventDefault();
  const name = event.target.elements.name.value.trim();
  if (!name || state.categories.some(entry => entry.id !== categoryInEdit && entry.name.toLowerCase() === name.toLowerCase())) {
    formError('category-error', 'Enter a category name that is unique.');
    return;
  }
  const item = state.categories.find(entry => entry.id === categoryInEdit);
  if (item) item.name = name;
  else state.categories.push({ id: 'category-' + state.nextKey++, name });
  el('category-dialog').close();
  save('Category saved.');
});
el('new-menu-item').addEventListener('click', () => openItem());
el('add-option').addEventListener('click', () => {
  if (el('addon-fields').children.length >= 8) {
    formError('item-error', 'An item can have up to eight add-ons.');
    return;
  }
  formError('item-error');
  addOptionRow().focus();
});
el('addon-fields').addEventListener('click', event => {
  const button = event.target.closest('[data-remove-option]');
  if (!button) return;
  button.closest('.addon-row').remove();
  el('add-option').focus();
});
el('menu-admin-list').addEventListener('click', event => {
  const edit = event.target.closest('[data-edit-item]');
  const stock = event.target.closest('[data-stock]');
  if (edit) openItem(edit.dataset.editItem);
  if (stock) {
    const item = findMenu(stock.dataset.stock);
    item.availability = item.availability === 'available' ? 'sold-out' : 'available';
    save(item.name + ' marked ' + AVAILABILITY[item.availability].toLowerCase() + '.');
  }
});

el('item-form').addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(event.target);
  const name = data.get('name').trim();
  const price = priceFrom(data.get('price'));
  const names = data.getAll('addon-name');
  const prices = data.getAll('addon-price');
  const addons = names.map((value, index) => ({ name: value.trim(), price: priceFrom(prices[index]) }));
  if (!name || !Number.isSafeInteger(price) || price < 0 ||
      addons.some(option => !option.name || !Number.isSafeInteger(option.price) || option.price < 0) ||
      new Set(addons.map(option => option.name.toLowerCase())).size !== addons.length) {
    formError('item-error', 'Enter a name and a valid price. Use a different name for each add-on.');
    return;
  }
  const existing = findMenu(itemInEdit);
  const update = { id: existing?.id ?? 'item-' + state.nextKey++, name, price, category: data.get('category'),
    description: data.get('description').trim(), availability: data.get('availability'), addons };
  if (existing) state.menu[state.menu.indexOf(existing)] = update;
  else state.menu.push(update);
  el('item-dialog').close();
  save(name + ' saved to the menu.');
});
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => el(button.dataset.close).close());
}

function updateMenuShare(){
  const table=el('menu-qr-table').value;
  const link='/menu/'+remoteSlug+(table?'?table='+encodeURIComponent(table):'');
  const qr='/api/profile/qr?target=restaurant'+(table?'&table='+encodeURIComponent(table):'');
  el('guest-link').href=link;el('customer-qr').src=qr;el('guest-qr-download').href=qr;
}
el('menu-qr-table').onchange=updateMenuShare;
el('customer-link').onclick=()=>{
  el('menu-qr-table').innerHTML='<option value="">Dine-in and takeaway</option>'+state.tables.map(table=>`<option value="${table.id}">Table ${table.id}</option>`).join('');
  updateMenuShare();el('menu-share').showModal();
};
function renderFloorEditor() {
  el('floor-editor').innerHTML=state.tables.map(table=>`<div class="order-line"><span>Table ${table.id} · ${html(table.zone)} · ${table.seats} seats</span>
    <div class="platform-actions"><button type="button" class="button button-secondary" data-edit-table="${table.id}">Edit</button>
    <button type="button" class="button button-secondary" data-remove-table="${table.id}" ${state.tables.length===1 || state.orders[table.id]?.draft.length || state.orders[table.id]?.tickets.length ? 'disabled':''}>Remove</button></div></div>`).join('');
}
el('floor-settings').onclick=()=>{
  el('floor-form').reset();formError('floor-error');renderFloorEditor();el('floor-dialog').showModal();
};
el('floor-editor').onclick=event=>{
  const remove=event.target.closest('[data-remove-table]'),edit=event.target.closest('[data-edit-table]'), form=el('floor-form');
  if(edit){
    const table=state.tables.find(item=>item.id===edit.dataset.editTable);
    form.elements.number.value=Number(table.id);form.elements.seats.value=table.seats;form.elements.zone.value=table.zone;form.elements.zone.focus();
  }
  if(remove){
    const id=remove.dataset.removeTable,order=state.orders[id];
    if(state.tables.length===1 || order?.draft.length || order?.tickets.length)return;
    state.tables=state.tables.filter(table=>table.id!==id);
    delete state.orders[id];if(activeOrder===id)activeOrder=state.tables[0].id;
    save('Table '+id+' removed.');renderFloorEditor();
  }
};
el('floor-form').onsubmit=event=>{
  event.preventDefault();
  const form=event.target;
  const id=String(Number(form.elements.number.value)).padStart(2,'0');
  const seats=Number(form.elements.seats.value),zone=form.elements.zone.value.trim();
  if(!zone){formError('floor-error','Enter a service zone.');return;}
  const existing=state.tables.find(table=>table.id===id);
  if(existing)Object.assign(existing,{seats,zone});
  else state.tables.push({id,seats,zone});
  state.tables.sort((first,second)=>first.id.localeCompare(second.id));
  form.reset();formError('floor-error');save('Table '+id+' saved.');renderFloorEditor();
};
async function renderStaff() {
  const status=el('staff-status');
  try {
    const {staff}=await vskApi('/api/restaurant/staff');
    el('staff-list').innerHTML=staff.map(user=>`<div class="order-line"><span>${html(user.name)} · ${html(user.role)}</span><button type="button" class="button button-secondary" data-remove-staff="${html(user.id)}">Remove access</button></div>`).join('')||'<p>No staff have joined yet.</p>';
  } catch(error) {vskStatus(status,error.message);}
}
async function staffAction(body) {
  return vskApi('/api/restaurant/staff',{method:'POST',body});
}
el('staff-access').onclick=()=>{
  vskStatus(el('staff-status'),'');
  el('owner-staff').hidden=accessRole!=='owner';
  el('staff-dialog').showModal();
  if(accessRole==='owner')renderStaff();
};
el('issue-invite').onclick=async()=>{
  try{
    const result=await staffAction({action:'invite',role:el('staff-role').value});
    el('staff-invite-code').textContent=result.code;
    vskStatus(el('staff-status'),'Invite valid for 24 hours. Give this code to the staff member.');
  }catch(error){vskStatus(el('staff-status'),error.message);}
};
el('join-staff').onclick=async()=>{
  try{await staffAction({action:'join',code:el('join-code').value});location.reload();}
  catch(error){vskStatus(el('staff-status'),error.message);}
};
el('staff-list').onclick=async event=>{
  const button=event.target.closest('[data-remove-staff]');if(!button)return;
  try{await staffAction({action:'remove',member:button.dataset.removeStaff});await renderStaff();}
  catch(error){vskStatus(el('staff-status'),error.message);}
};
(async()=>{
  try{
    await vskSession();await refreshRemote();
    document.querySelector('.pos-nav').hidden=false;
    document.querySelector('[data-view=menu-admin]').hidden=accessRole!=='owner';
    el('floor-settings').hidden=accessRole!=='owner';
    for(const view of ['floor','bills'])document.querySelector('[data-view='+view+']').hidden=accessRole==='kitchen';
    showView(accessRole==='kitchen'?'kitchen':'floor');notice('');
    setInterval(()=>refreshRemote().catch(error=>notice(error.message)),4000);
  }catch(error){notice(error.message);}
})();
