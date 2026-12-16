import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const pub = resolve(root, 'public');
const data = resolve(process.env.VASUKI_DATA_DIR || resolve(root, 'data'));
await mkdir(data, { recursive: true });
const db = new DatabaseSync(resolve(data, 'workspace.sqlite'));
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,secret TEXT NOT NULL,restaurant TEXT UNIQUE NOT NULL,payload TEXT NOT NULL,profile TEXT NOT NULL,rev INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES accounts(id),expires INTEGER NOT NULL,created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS store_orders(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES accounts(id),request_id TEXT NOT NULL,request_hash TEXT NOT NULL,payload TEXT NOT NULL,UNIQUE(owner,request_id));
  CREATE TABLE IF NOT EXISTS guest_orders(token TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES accounts(id),request_id TEXT NOT NULL,request_hash TEXT NOT NULL,ticket INTEGER NOT NULL,table_id TEXT NOT NULL,UNIQUE(owner,request_id));
`);
const seed = await readFile(resolve(root, 'menu-seed.json'), 'utf8');
const random = () => randomBytes(16).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
const account = id => db.prepare('SELECT * FROM accounts WHERE id=?').get(id);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (value, length = 100) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const json = (res, status, payload, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(payload)); };
const secretFor = (password, salt = random()) => salt + ':' + scryptSync(password, salt, 64).toString('hex');
const matches = (password, expected) => timingSafeEqual(Buffer.from(secretFor(password, expected.split(':')[0])), Buffer.from(expected));
const sessionHash = req => {
  const token = req.headers.cookie?.match(/(?:^|;\s*)vsk_session=([a-f0-9]{32})(?:;|$)/)?.[1];
  return token ? digest(token) : '';
};
function session(req, required = true) {
  const hash = sessionHash(req);
  const session = hash && db.prepare('SELECT owner,created FROM sessions WHERE hash=? AND expires>?').get(hash, Date.now());
  if (!session && required) fail(401, 'Sign in to continue.');
  return session ? { ...session, hash } : null;
}
const authCookie = (id, maxAge) => 'vsk_session=' + id + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (process.env.VASUKI_SECURE_COOKIE === '1' ? '; Secure' : '');
const attemptMap = new Map();
function rate(key, max, period = 60000) {
  const now = Date.now();
  if (attemptMap.size >= 2000) for (const [id, item] of attemptMap) if (item.until <= now) attemptMap.delete(id);
  const entry = attemptMap.get(key);
  if (entry && entry.until > now) {
    if (entry.count >= max) fail(429, 'Too many attempts. Wait and try again.');
    entry.count++;
  } else if (attemptMap.size < 4000) attemptMap.set(key, { count: 1, until: now + period });
  else fail(429, 'Busy. Try again shortly.');
}
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'Use JSON.');
  const chunks = [];
  let count = 0;
  for await (const chunk of req) {
    count += chunk.length;
    if (count > 2_500_000) fail(413, 'This request is too large.');
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw Error();
    return result;
  } catch { fail(400, 'Invalid request.'); }
}
function checkOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') fail(403, 'Cross-site requests are blocked.');
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) fail(403, 'Request origin does not match.');
}
const slugOf = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'restaurant';
const defaultProfile = name => ({ name, headline:'', bio:'', email:'', website:'', linkedin:'', instagram:'', phone:'', whatsapp:'', theme:'enterprise', photo:'', published:false, showEmail:true, showLinks:true, showPhone:false });
function identity(row, sessionInfo) {
  return { name:row.name, email:row.email, id:row.id, restaurant:row.restaurant, cardOperator:process.env.VASUKI_ADMIN_EMAIL?.toLowerCase()===row.email, sessionStarted:sessionInfo.created };
}
function url(value) {
  const candidate = text(value, 300);
  if (!candidate) return '';
  try { const parsed = new URL(candidate); if (['https:', 'http:'].includes(parsed.protocol)) return parsed.href; } catch {}
  fail(422, 'Social and website links must start with https:// or http://.');
}
function profileUpdate(body) {
  const email = text(body.email, 180);
  const name = text(body.name, 64);
  if (!name) fail(422, 'Enter a display name.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(422, 'Enter a valid contact email.');
  const photo = text(body.photo, 600000);
  if (photo && !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo)) fail(422, 'Use a JPG, PNG or WebP photo.');
  const theme = ['enterprise', 'teal', 'midnight'].includes(body.theme) ? body.theme : 'enterprise';
  return { name, headline:text(body.headline,90), bio:text(body.bio,400), email, website:url(body.website), linkedin:url(body.linkedin),
    instagram:url(body.instagram), phone:text(body.phone,25), whatsapp:text(body.whatsapp,25),
    theme, photo, published:body.published===true, showEmail:body.showEmail===true, showLinks:body.showLinks===true, showPhone:body.showPhone===true };
}
function publicProfile(p) {
  const { name, headline, bio, theme, photo } = p;
  return {name, headline, bio, theme, photo, email:p.showEmail ? p.email : '', phone:p.showPhone ? p.phone : '',
    whatsapp:p.showPhone ? p.whatsapp : '', website:p.showLinks ? p.website : '', linkedin:p.showLinks ? p.linkedin : '', instagram:p.showLinks ? p.instagram : ''};
}
const products = [
  {id:'pvc-custom',name:'Custom Printed PVC NFC Card',price:11900,bulk:8900,threshold:100,min:25,img:'pvc.webp'},
  {id:'pvc-blank',name:'Blank White PVC NFC Card',price:5000,bulk:4900,threshold:99,min:1,img:'pvc.webp'},
  {id:'metal-custom',name:'Custom Printed Metal NFC Card',price:79900,bulk:49900,threshold:100,min:1,img:'metal.webp'},
  {id:'metal-blank',name:'Blank Metal NFC Card',price:50000,bulk:37500,threshold:100,min:1,img:'metal.webp'},
  {id:'wood-custom',name:'Custom Printed Wooden NFC Card',price:69900,bulk:39900,threshold:100,min:1,img:'wooden.webp'},
  {id:'wood-blank',name:'Blank Wooden NFC Card',price:40000,bulk:29900,threshold:100,min:1,img:'wooden.webp'},
  {id:'review-stand',name:'Pre-designed Google Review Stand',price:40000,min:1,img:'review-stand.webp'},
  {id:'keychain',name:'NFC Keychain',price:5000,min:100,img:'keychain.webp'},
  {id:'ntag213',name:'Blank NTAG213 Sticker',price:21300,min:100,img:'tag.webp'}
];
function storeQuote(request) {
  if (!Array.isArray(request.items) || !request.items.length || request.items.length > products.length) fail(422,'Add at least one product.');
  const seen = new Set();
  const items = request.items.map(({id,qty}) => {
    const product = products.find(item => item.id === id);
    if (!product || seen.has(id)) fail(422,'Select valid products.');
    seen.add(id);
    if (!Number.isInteger(qty) || qty < product.min || qty > 5000) fail(422, product.name + ' requires at least ' + product.min + ' units.');
    const unit = product.bulk && qty >= product.threshold ? product.bulk : product.price;
    return {id,name:product.name,qty,unit};
  });
  const subtotal = items.reduce((sum, item) => sum + item.unit * item.qty,0);
  return { items, subtotal, shipping:subtotal>=100000 ? 0 : null, total:subtotal>=100000 ? subtotal : null };
}
const requestId = input => {
  if (typeof input !== 'string' || !/^[a-zA-Z0-9-]{18,72}$/.test(input)) fail(422,'Invalid request identifier.');
  return input;
};
function restaurantState(row) {
  const state=JSON.parse(row.payload);
  state.tables ??= [...tables].map((id,index)=>({id,seats:[2,2,4,4,6,2,4,4][index],zone:index<5?'Dining room':'Terrace'}));
  return state;
}
function restaurantMenu(row) {
  const state = restaurantState(row);
  return { name:row.name, categories:state.categories,tables:state.tables,
    items:state.menu.filter(item => item.availability === 'available' || item.availability === 'sold-out').map(({id,name,description,category,price,addons,availability}) => ({id,name,description,category,price,addons,availability})) };
}
function validStaffState(state) {
  if (!state || !Array.isArray(state.menu) || !Array.isArray(state.categories) || !Array.isArray(state.closed) ||
      !Array.isArray(state.tables) || !state.tables.length || state.tables.length>99 ||
      !state.tables.every(table=>table && typeof table.id==='string' && /^\d{2}$/.test(table.id) && Number(table.id)>0 && Number.isInteger(table.seats) && table.seats>=1 && table.seats<=100 && typeof table.zone==='string' && table.zone.trim().length>0 && table.zone.length<=45) || new Set(state.tables.map(table=>table.id)).size!==state.tables.length ||
      !state.orders || typeof state.orders !== 'object' || Array.isArray(state.orders) ||
      state.menu.length > 500 || state.categories.length > 100 || Object.keys(state.orders).length > 250 ||
      !['nextTicket','nextBill','nextTakeaway','nextKey'].every(key => Number.isSafeInteger(state[key]) && state[key]>0)) fail(422,'Invalid workspace data.');
  const goodPrice = v => Number.isInteger(v) && v >= 0 && v < 100000000;
  if (!state.categories.every(item=>item && typeof item.id==='string' && typeof item.name==='string') ||
      !state.menu.every(item=>item && typeof item.id==='string' && typeof item.name==='string' && goodPrice(item.price)
      && Array.isArray(item.addons) && item.addons.length <= 8 && item.addons.every(addon=>typeof addon?.name==='string' && goodPrice(addon.price)))) fail(422,'Invalid menu data.');
  return JSON.stringify(state);
}

db.exec(`CREATE TABLE IF NOT EXISTS cards(code_hash TEXT PRIMARY KEY, owner TEXT REFERENCES accounts(id), label TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS connections(sender TEXT REFERENCES accounts(id),recipient TEXT REFERENCES accounts(id),accepted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(sender,recipient));`);
db.exec(`CREATE TABLE IF NOT EXISTS staff(member TEXT PRIMARY KEY REFERENCES accounts(id),owner TEXT NOT NULL REFERENCES accounts(id),role TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS staff_invites(hash TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES accounts(id),role TEXT NOT NULL,expires INTEGER NOT NULL);`);
function restaurantAccess(row) {
  const membership=db.prepare('SELECT owner,role FROM staff WHERE member=?').get(row.id);
  return membership ? {row:account(membership.owner),role:membership.role} : {row,role:'owner'};
}
function enforceStaffRole(role, current, update) {
  if(role==='owner')return;
  if (role==='service') {
    for(const key of ['menu','categories','nextKey','tables']) if(JSON.stringify(current[key])!==JSON.stringify(update[key])) fail(403,'Only the restaurant owner can edit the menu.');
    return;
  }
  const comparison=structuredClone(current);
  const next={queued:'preparing',preparing:'ready'};
  let changes=0;
  for(const [id,order] of Object.entries(comparison.orders)){
    for(const ticket of order.tickets){
      const candidate=update.orders[id]?.tickets?.find(entry=>entry.id===ticket.id);
      if(candidate && candidate.stage!==ticket.stage && candidate.stage===next[ticket.stage]){
        ticket.stage=candidate.stage;changes++;
      }
    }
  }
  if(changes>1||JSON.stringify(comparison)!==JSON.stringify(update))fail(403,'Kitchen staff can only advance ticket status.');
}
db.exec('CREATE TABLE IF NOT EXISTS theme_trials(owner TEXT PRIMARY KEY REFERENCES accounts(id),ends INTEGER NOT NULL)');
const trialEnds = id => db.prepare('SELECT ends FROM theme_trials WHERE owner=?').get(id)?.ends || null;
const tables = new Set(['01','02','03','04','05','06','07','08']);

function guestDraft(row, input) {
  const key = requestId(input.requestId);
  const fingerprint = digest(JSON.stringify(input));
  const previous = db.prepare('SELECT * FROM guest_orders WHERE owner=? AND request_id=?').get(row.id,key);
  if (previous) {
    if (previous.request_hash !== fingerprint) fail(409,'This request has already been used with different items.');
    return {token:previous.token,ticket:previous.ticket};
  }
  const state = restaurantState(row);
  const table = text(input.table,8);
  if (table !== 'takeaway' && !state.tables.some(item=>item.id===table)) fail(422,'Select a valid table or takeaway.');
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 20) fail(422,'Select 1–20 menu items.');
  const lines = input.items.map(line => {
    const item = state.menu.find(entry=>entry.id===line.id);
    if (!item || item.availability!=='available') fail(409,'A menu item is no longer available. Refresh the menu and update your order.');
    if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > 20 || !Array.isArray(line.addons) || line.addons.length>8 || new Set(line.addons).size!==line.addons.length) fail(422,'Review the selected quantities and add-ons.');
    const selected = line.addons.map(index=>{
      if (!Number.isInteger(index) || !item.addons[index]) fail(409,'An add-on changed. Refresh the menu.');
      return item.addons[index];
    });
    const unit = item.price + selected.reduce((sum,option)=>sum+option.price,0);
    if (line.unit !== unit || line.name !== item.name || JSON.stringify(line.extras)!==JSON.stringify(selected.map(option=>option.name))) fail(409,'Menu prices or options changed. Refresh the menu and review your order.');
    return { itemId:item.id,name:item.name,unit,qty:line.qty,extras:selected.map(option=>option.name),note:text(line.note,120) };
  });
  const id = table === 'takeaway' ? 'T-' + String(state.nextTakeaway++).padStart(2,'0') : table;
  const order = state.orders[id] ??= {draft:[],tickets:[],note:''};
  if (order.tickets.length >= 30 || Object.keys(state.orders).length>200) fail(409,'This counter has too many open tickets. Ask staff for help.');
  const ticket = state.nextTicket++;
  const token = random();
  order.tickets.push({id:ticket,stage:'queued',lines,note:text(input.note,150)});
  db.exec('BEGIN IMMEDIATE');
  try {
    const change = db.prepare('UPDATE accounts SET payload=?,rev=rev+1 WHERE id=? AND rev=?').run(JSON.stringify(state),row.id,row.rev);
    if (!change.changes) fail(409,'The workspace changed. Refresh and try again.');
    db.prepare('INSERT INTO guest_orders VALUES (?,?,?,?,?,?)').run(token,row.id,key,fingerprint,ticket,id);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return {token,ticket};
}

async function api(req,res,path) {
  const method = req.method;
  if (!['GET','HEAD'].includes(method)) checkOrigin(req);
  const ip = req.socket.remoteAddress || 'local';
  if (method==='POST' && ['/api/signup','/api/login'].includes(path)) {
    rate('auth:'+ip,12);
    const input = await body(req);
    const email = text(input.email,180).toLowerCase();
    const password = input.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password!=='string' || password.length<10 || password.length>128) fail(422,'Use a valid email and a password with 10–128 characters.');
    let row = db.prepare('SELECT * FROM accounts WHERE email=?').get(email);
    if (path==='/api/signup') {
      if (row) fail(409,'This email already has a local account.');
      if (email===process.env.VASUKI_ADMIN_EMAIL?.toLowerCase() && (!process.env.VASUKI_OPERATOR_SETUP_CODE ||
          !timingSafeEqual(Buffer.from(digest(text(input.operatorCode,160))),Buffer.from(digest(process.env.VASUKI_OPERATOR_SETUP_CODE))))) fail(403,'Operator registration requires the configured setup code.');
      const name = text(input.name,70);
      if (!name) fail(422,'Enter your name or restaurant name.');
      const id = random();
      db.prepare('INSERT INTO accounts(id,email,name,secret,restaurant,payload,profile) VALUES(?,?,?,?,?,?,?)')
        .run(id,email,name,secretFor(password),slugOf(name)+'-'+id.slice(0,8),seed,JSON.stringify(defaultProfile(name)));
      row=account(id);
    } else if (!row || !matches(password,row.secret)) fail(401,'Email or password is incorrect.');
    const token = random(), hash = digest(token), created = Date.now(), age=60*60*24*14;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM sessions WHERE owner=?').run(row.id);
      db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash,row.id,created+age*1000,created);
      db.exec('COMMIT');
    } catch(error) { db.exec('ROLLBACK'); throw error; }
    return json(res,200,identity(row,{created}),{'Set-Cookie':authCookie(token,age)});
  }
  if (method==='POST' && path==='/api/logout') {
    db.prepare('DELETE FROM sessions WHERE hash=?').run(sessionHash(req));
    return json(res,200,{ok:true},{'Set-Cookie':authCookie('',0)});
  }
  if (method==='GET' && path==='/api/store/products') return json(res,200,{products});
  if (method==='POST' && path==='/api/store/quote') return json(res,200,storeQuote(await body(req)));

  const publicId = path.match(/^\/api\/p\/([a-f0-9]{32})$/)?.[1];
  if (method==='GET' && publicId) {
    const row = account(publicId), profile = row && JSON.parse(row.profile);
    if (!profile?.published) fail(404,'This profile is unavailable.');
    if (profile.theme === "midnight" && !(trialEnds(publicId)>Date.now())) profile.theme="enterprise";
    return json(res,200,publicProfile(profile));
  }
  const menuRoute = path.match(/^\/api\/restaurants\/([a-z0-9-]{1,68})(\/orders)?$/);
  if (menuRoute) {
    const row = db.prepare('SELECT * FROM accounts WHERE restaurant=?').get(menuRoute[1]);
    if (!row) fail(404,'Restaurant not found.');
    if (method==='GET' && !menuRoute[2]) return json(res,200,restaurantMenu(row));
    if (method==='POST' && menuRoute[2]) {
      rate('guest:'+ip,40);
      const input=await body(req);
      return json(res,201,guestDraft(account(row.id),input));
    }
  }
  const tracker = path.match(/^\/api\/guest-orders\/([a-f0-9]{32})$/)?.[1];
  if (method==='GET' && tracker) {
    const row = db.prepare('SELECT * FROM guest_orders WHERE token=?').get(tracker);
    if (!row) fail(404,'Order not found.');
    const restaurant = restaurantState(account(row.owner));
    const ticket = restaurant.orders[row.table_id]?.tickets.find(item=>item.id===row.ticket);
    return json(res,200,{ticket:row.ticket,status:ticket?.stage || 'closed'});
  }

  const active = session(req), row = account(active.owner);
  if (method==='GET' && path==='/api/me') return json(res,200,identity(row,active));
  if(path==='/api/restaurant/staff'){
    const access=restaurantAccess(row);
    if(method==='GET'){
      if(access.role!=='owner')fail(403,'Only restaurant owners can manage staff.');
      return json(res,200,{staff:db.prepare('SELECT a.name,a.email,a.id,staff.role FROM staff JOIN accounts a ON staff.member=a.id WHERE staff.owner=?').all(row.id)});
    }
    if(method==='POST'){
      const input=await body(req);
      if(input.action==='join'){
        const code=text(input.code,32);
        const invite=db.prepare('SELECT * FROM staff_invites WHERE hash=? AND expires>?').get(digest(code),Date.now());
        if(!invite || invite.owner===row.id || access.role!=='owner')fail(422,'This invite is invalid or expired. A staff account can join one workspace.');
        db.exec('BEGIN IMMEDIATE');
        try{
          db.prepare('INSERT INTO staff VALUES(?,?,?)').run(row.id,invite.owner,invite.role);
          db.prepare('DELETE FROM staff_invites WHERE hash=?').run(digest(code));
          db.exec('COMMIT');
        }catch(error){db.exec('ROLLBACK');throw error;}
        return json(res,200,{ok:true});
      }
      if(access.role!=='owner')fail(403,'Only restaurant owners can manage staff.');
      if(input.action==='remove'){
        db.prepare('DELETE FROM staff WHERE owner=? AND member=?').run(row.id,text(input.member,32));
        return json(res,200,{ok:true});
      }
      if(input.action!=='invite' || !['service','kitchen'].includes(input.role))fail(422,'Select a valid staff role.');
      rate('invite:'+row.id,25);
      const code=random();
      db.prepare('INSERT INTO staff_invites VALUES(?,?,?,?)').run(digest(code),row.id,input.role,Date.now()+86400000);
      return json(res,201,{code});
    }
  }
  if (path==='/api/restaurant') {
    const access=restaurantAccess(row);
    if (method==='GET') return json(res,200,{state:restaurantState(access.row),revision:access.row.rev,slug:access.row.restaurant,role:access.role});
    if (method==='PUT') {
      const update=await body(req);
      const current=restaurantAccess(account(active.owner));
      if (!Number.isSafeInteger(update.revision) || update.revision<0) fail(422,'Invalid workspace revision.');
      if(current.row.rev!==update.revision)fail(409,'The workspace changed on another screen. The latest orders have been loaded.');
      const payload=validStaffState(update.state);
      const previous=restaurantState(current.row);
      if(previous.tables.some(table=>!update.state.tables.some(next=>next.id===table.id) &&
        (previous.orders[table.id]?.tickets.length||previous.orders[table.id]?.draft.length))) fail(409,'Close the open order before removing that table.');
      enforceStaffRole(current.role,previous,update.state);
      const result=db.prepare('UPDATE accounts SET payload=?,rev=rev+1 WHERE id=? AND rev=?').run(payload,current.row.id,update.revision);
      if (!result.changes) fail(409,'The workspace changed on another screen. The latest orders have been loaded.');
      return json(res,200,{revision:update.revision+1});
    }
  }
  if (path==='/api/profile') {
    if (method==='GET') {
      const cards=db.prepare('SELECT label FROM cards WHERE owner=?').all(row.id);
      return json(res,200,{id:row.id,profile:JSON.parse(row.profile),cards,trialEnds:trialEnds(row.id)});
    }
    if (method==='PUT') {
      const profile=profileUpdate(await body(req));
      if(profile.theme==="midnight" && !(trialEnds(row.id)>Date.now())) fail(422,"Start the premium theme trial or select a free theme.");
      db.prepare('UPDATE accounts SET profile=? WHERE id=?').run(JSON.stringify(profile),row.id);
      return json(res,200,{profile});
    }
  }
  if(method==='POST' && path==='/api/profile/theme-trial'){
    const ends=Date.now()+7*86400000;
    const changed=db.prepare('INSERT OR IGNORE INTO theme_trials VALUES(?,?)').run(row.id,ends);
    if(!changed.changes)fail(409,'This account has already started its theme trial.');
    return json(res,201,{trialEnds:ends});
  }
  if (method==='GET' && path==='/api/profile/qr') {
    const source = new URL(req.url,'http://local');
    const prefix=process.env.VASUKI_PUBLIC_ORIGIN || `http://${req.headers.host}`;
    const link = source.searchParams.get('target')==='restaurant'
      ? new URL('/menu/'+restaurantAccess(row).row.restaurant,prefix)
      : new URL('/c/'+row.id,prefix);
    const table = source.searchParams.get('table');
    if (source.searchParams.get('target')==='restaurant' && restaurantState(restaurantAccess(row).row).tables.some(item=>item.id===table)) link.searchParams.set('table',table);
    const {default: qr} = await import('qrcode');
    const png = await qr.toBuffer(link.href,{width:320,margin:3,errorCorrectionLevel:'M'});
    res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});
    return res.end(png);
  }
  if (method==='POST' && path==='/api/cards/issue') {
    if (!process.env.VASUKI_ADMIN_EMAIL || process.env.VASUKI_ADMIN_EMAIL.toLowerCase()!==row.email) fail(403,'Card issue is restricted to the configured operator.');
    const input=await body(req), label=text(input.label,60);
    if (!label) fail(422,'Enter a card label.');
    const code=random();
    db.prepare('INSERT INTO cards(code_hash,label) VALUES(?,?)').run(digest(code),label);
    return json(res,201,{code});
  }
  if (method==='POST' && path==='/api/cards/claim') {
    rate('claim:'+row.id,20);
    const code=text((await body(req)).code,32).toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(code)) fail(422,'Enter a valid activation code.');
    const result=db.prepare('UPDATE cards SET owner=? WHERE code_hash=? AND owner IS NULL').run(row.id,digest(code));
    if (!result.changes) fail(409,'This activation code is unavailable.');
    return json(res,200,{ok:true});
  }
  if (path==='/api/connections') {
    if(method==='GET') return json(res,200,{connections:db.prepare(`SELECT c.sender,c.recipient,c.accepted,a.id AS profileId,a.name
      FROM connections c JOIN accounts a ON a.id=CASE WHEN c.sender=? THEN c.recipient ELSE c.sender END WHERE c.sender=? OR c.recipient=?`).all(row.id,row.id,row.id)});
    if(method==='POST') {
      const input=await body(req), other=text(input.id,32);
      const friend=account(other);
      if (!friend || other===row.id) fail(422,'Choose another published Vasuki profile.');
      if(input.action==='accept') {
        const result=db.prepare('UPDATE connections SET accepted=1 WHERE sender=? AND recipient=?').run(other,row.id);
        if (!result.changes) fail(404,'Invite not found.');
      } else if (input.action==='remove') db.prepare('DELETE FROM connections WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)').run(row.id,other,other,row.id);
      else if (input.action==='invite' && JSON.parse(friend.profile).published) {
        const pending=db.prepare('SELECT * FROM connections WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)').get(row.id,other,other,row.id);
        if (pending) fail(409,'A connection or invite already exists.');
        db.prepare('INSERT INTO connections(sender,recipient) VALUES(?,?)').run(row.id,other);
      } else fail(422,'This connection request could not be completed.');
      return json(res,200,{ok:true});
    }
  }
  if (path.startsWith('/api/operator/store-orders')) {
    if(process.env.VASUKI_ADMIN_EMAIL?.toLowerCase()!==row.email)fail(403,'Store order management is restricted to the configured operator.');
    if(method==='GET' && path==='/api/operator/store-orders') {
      const orders=db.prepare('SELECT payload FROM store_orders ORDER BY rowid DESC').all().map(entry=>{
        const {artwork,...order}=JSON.parse(entry.payload);
        return order;
      });
      return json(res,200,{orders});
    }
    const match=path.match(/^\/api\/operator\/store-orders\/([a-f0-9]{32})(\/artwork)?$/);
    const order=match && db.prepare('SELECT payload FROM store_orders WHERE id=?').get(match[1]);
    if (!order) fail(404,'Order not found.');
    const payload=JSON.parse(order.payload);
    if(method==='GET' && match[2]){
      const screenshot=payload.artwork?.match(/^data:(application\/pdf|image\/png|image\/jpeg);base64,(.+)$/);
      if(!screenshot)fail(404,'No artwork attached.');
      const extension={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'}[screenshot[1]];
      res.writeHead(200,{'Content-Type':screenshot[1],'Content-Disposition':'attachment; filename="artwork.'+extension+'"','Cache-Control':'no-store'});
      return res.end(Buffer.from(screenshot[2],'base64'));
    }
    if(method==='PATCH' && !match[2]){
      const input=await body(req);
      const next={'COD order requested':['Confirmed','Cancelled'],'Confirmed':['Dispatched','Cancelled'],'Dispatched':['Delivered']};
      const latest=JSON.parse(db.prepare('SELECT payload FROM store_orders WHERE id=?').get(match[1]).payload);
      if(!next[latest.status]?.includes(input.status))fail(409,'This status change is unavailable.');
      if(latest.shipping===null && input.status==='Confirmed'){
        if(!Number.isInteger(input.shipping) || input.shipping<0 || input.shipping>100000)fail(422,'Enter a delivery charge before confirming this order.');
        latest.shipping=input.shipping;latest.total=latest.subtotal+input.shipping;
      }
      latest.status=input.status;
      db.prepare('UPDATE store_orders SET payload=? WHERE id=?').run(JSON.stringify(latest),match[1]);
      return json(res,200,{ok:true});
    }
  }
  if (path==='/api/store/orders') {
    if(method==='GET') return json(res,200,{orders:db.prepare('SELECT payload FROM store_orders WHERE owner=? ORDER BY rowid DESC').all(row.id).map(order=>{const {artwork,...receipt}=JSON.parse(order.payload);return receipt;})});
    if(method==='POST') {
      rate('store:'+row.id,20);
      const input=await body(req), key=requestId(input.requestId), hash=digest(JSON.stringify(input));
      const prev=db.prepare('SELECT payload,request_hash FROM store_orders WHERE owner=? AND request_id=?').get(row.id,key);
      if (prev) {
        if (prev.request_hash!==hash) fail(409,'This request has already been used with different details.');
        return json(res,200,JSON.parse(prev.payload));
      }
      const quote=storeQuote(input), address=text(input.address,240), phone=text(input.phone,25);
      if (address.length<12 || phone.replace(/[^0-9]/g,'').length<10) fail(422,'Enter a complete address and phone number.');
      const artwork=text(input.artwork,2400000);
      const needsArtwork=quote.items.some(item=>item.id.endsWith('-custom'));
      if (needsArtwork && !/^data:(?:application\/pdf|image\/(?:png|jpeg));base64,[A-Za-z0-9+/]+={0,2}$/.test(artwork)) fail(422,'Attach a PDF, JPG or PNG design for printed cards.');
      const order={...quote,id:random(),time:Date.now(),address,phone,status:'COD order requested',method:'COD',name:row.name,hasArtwork:needsArtwork};
      db.prepare('INSERT INTO store_orders VALUES(?,?,?,?,?)').run(order.id,row.id,key,hash,JSON.stringify({...order,artwork:needsArtwork?artwork:''}));
      return json(res,201,order);
    }
  }
  fail(404,'Request not found.');
}

const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp'};
const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  try {
    const path=decodeURIComponent(new URL(req.url,'http://local').pathname);
    if(path.startsWith('/api/')) return await api(req,res,path);
    if(!['GET','HEAD'].includes(req.method)) fail(405,'Method not allowed.');
    const route=path==='/'?'/index.html':path==='/app'?'/profile-manager.html':path.startsWith('/c/')?'/public-profile.html':path.startsWith('/menu/')?'/customer-menu.html':path;
    const file=resolve(pub,'.'+route);
    if(!file.startsWith(pub+sep) || !mime[extname(file)]) fail(404,'Page not found.');
    if(!(await stat(file).catch(()=>null))?.isFile()) fail(404,'Page not found.');
    res.writeHead(200,{'Content-Type':mime[extname(file)],'Cache-Control':'no-cache'});
    res.end(req.method==='HEAD'?undefined:await readFile(file));
  } catch(error) {
    if(res.headersSent) { res.end(); return; }
    if (!error.status) console.error(error.message);
    json(res,error.status||500,{message:error.status?error.message:'Something went wrong. Please try again.'});
  }
});
const port=Number(process.env.PORT || 4173);
server.listen(port,process.env.VASUKI_HOST || '127.0.0.1',()=>console.log('Vasuki NFC preview listening on port '+server.address().port));
