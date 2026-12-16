const TABLES = [
  { id: '01', seats: 2, zone: 'Dining room' }, { id: '02', seats: 2, zone: 'Dining room' },
  { id: '03', seats: 4, zone: 'Dining room' }, { id: '04', seats: 4, zone: 'Dining room' },
  { id: '05', seats: 6, zone: 'Dining room' }, { id: '06', seats: 2, zone: 'Terrace' },
  { id: '07', seats: 4, zone: 'Terrace' }, { id: '08', seats: 4, zone: 'Terrace' }
];

const STAGES = {
  queued: { label: 'Queued', action: 'Start preparing', next: 'preparing' },
  preparing: { label: 'Preparing', action: 'Mark ready', next: 'ready' },
  ready: { label: 'Ready', action: '', next: null }
};
const AVAILABILITY = { available: 'Available', 'sold-out': 'Sold out', hidden: 'Hidden' };
const PAYMENTS = ['Cash', 'UPI', 'Card', 'Other'];
const STORE_KEY = 'vasuki-restaurant-workspace-v2';
const OLD_KEY = 'vasuki-restaurant-demo-v1';
const seedRows = [
  ['chai', 'Masala chai', 'drinks', 70], ['latte', 'Café latte', 'drinks', 140],
  ['coldCoffee', 'Cold coffee', 'drinks', 160], ['sandwich', 'Grilled veg sandwich', 'food', 180],
  ['wrap', 'Paneer wrap', 'food', 210], ['pizza', 'Margherita pizza', 'food', 280],
  ['brownie', 'Chocolate brownie', 'desserts', 120], ['cheesecake', 'Classic cheesecake', 'desserts', 190]
];

function newState() {
  return {
    menu: seedRows.map(([id, name, category, rupees]) =>
      ({ id, name, category, price: rupees * 100, description: '', availability: 'available', addons: [] })),
    categories: [{ id: 'drinks', name: 'Drinks' }, { id: 'food', name: 'Food' }, { id: 'desserts', name: 'Desserts' }],
    orders: {}, closed: [], nextTicket: 1, nextBill: 1, nextTakeaway: 1, nextKey: 1
  };
}

function snapshot(item, addons, note) {
  return {
    itemId: item.id, name: item.name,
    unit: item.price + addons.reduce((sum, option) => sum + option.price, 0),
    extras: addons.map(option => option.name), note, qty: 1
  };
}

function migrateLegacy(raw) {
  const state = newState();
  const mapItems = items => Object.entries(items || {}).flatMap(([id, qty]) => {
    const item = state.menu.find(entry => entry.id === id);
    return item && Number.isInteger(qty) && qty > 0 ? [{ ...snapshot(item, [], ''), qty }] : [];
  });

  for (const table of TABLES) {
    const old = raw.orders?.[table.id];
    if (!old) continue;
    const draft = mapItems(old.draft);
    const tickets = (old.tickets || []).filter(ticket => Object.hasOwn(STAGES, ticket.stage))
      .map(ticket => ({ id: ticket.id, stage: ticket.stage, lines: mapItems(ticket.items), note: '' }));
    if (draft.length || tickets.length) state.orders[table.id] = { draft, tickets, note: '' };
  }
  state.closed = (raw.closed || []).filter(bill => TABLES.some(table => table.id === bill.table)).map(bill =>
    ({ id: bill.id, label: 'Table ' + bill.table, total: Math.round(bill.total * 100), time: bill.time, payment: '', lines: [] }));
  state.nextTicket = Math.max(raw.nextTicket || 1, ...Object.values(state.orders).flatMap(order => order.tickets.map(ticket => ticket.id + 1)));
  state.nextBill = Math.max(raw.nextBill || 1, ...state.closed.map(bill => bill.id + 1));
  return state;
}

function parseStored(raw) {
  const stored = JSON.parse(raw);
  if (!stored || !Array.isArray(stored.menu) || !Array.isArray(stored.categories) || !Array.isArray(stored.closed)
      || !stored.orders || typeof stored.orders !== 'object' ||
      !['nextTicket', 'nextBill', 'nextTakeaway', 'nextKey'].every(key => Number.isSafeInteger(stored[key]) && stored[key] > 0)) {
    throw new Error('Unrecognised workspace data');
  }
  return stored;
}
