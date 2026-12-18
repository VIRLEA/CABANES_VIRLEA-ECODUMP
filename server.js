// EcoDump - Express REST API + static front-end
require('dotenv').config();
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const pool = require('./db');

const app = express();
const MAX_PER_SLOT = 3;                       // max pickups per date + time slot
app.use(express.json());
app.use(session({ secret: process.env.SESSION_SECRET || 'ecodump-dev', resave: false, saveUninitialized: false, cookie: { maxAge: 3600000 } }));
app.use(express.static('public'));

// ---------- helpers ----------
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const wrap = fn => (req, res) => fn(req, res).catch(e => {
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Server error. Check the terminal.' });
});
const need = (...roles) => (req, res, next) => {          // login + role guard
  const u = req.session.user;
  if (!u) return res.status(401).json({ error: 'Please log in.' });
  if (roles.length && !roles.includes(u.role)) return res.status(403).json({ error: 'Not allowed for your role.' });
  next();
};
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// ---------- 1. REGISTRATION & LOGIN ----------
app.post('/api/register', wrap(async (req, res) => {
  const { fname, lname, email, phone, address, role, password } = req.body;
  if (![fname, lname, email, phone, address, password].every(v => v && String(v).trim())) throw fail(400, 'All fields are required.');
  if (!['Resident', 'Driver'].includes(role)) throw fail(400, 'Choose Resident or Driver.');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw fail(400, 'Enter a valid email address.');
  if (!/^09\d{2}-?\d{3}-?\d{4}$/.test(phone)) throw fail(400, 'Phone must look like 0999-999-9999.');
  if (password.length < 6) throw fail(400, 'Password must be at least 6 characters.');
  const [dup] = await pool.query('SELECT 1 FROM USER WHERE USER_EMAIL=?', [email]);
  if (dup.length) throw fail(409, 'That email is already registered.');
  const p = phone.replace(/-/g, '').replace(/^(\d{4})(\d{3})(\d{4})$/, '$1-$2-$3');
  await pool.query(
    'INSERT INTO USER (USER_FNAME,USER_LNAME,USER_EMAIL,USER_PHONE,USER_ADDRESS,USER_ROLE,USER_PASSWORD) VALUES (?,?,?,?,?,?,?)',
    [fname.trim(), lname.trim(), email.trim(), p, address.trim(), role, await bcrypt.hash(password, 10)]);
  res.json({ ok: true });
}));

app.post('/api/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const [[u]] = await pool.query('SELECT * FROM USER WHERE USER_EMAIL=?', [email || '']);
  if (!u || !(await bcrypt.compare(password || '', u.USER_PASSWORD))) throw fail(401, 'Wrong email or password.');
  if (u.ACCOUNT_STATUS !== 'Active') throw fail(403, 'Your account is ' + u.ACCOUNT_STATUS + '.');
  req.session.user = { id: u.USER_ID, name: u.USER_FNAME + ' ' + u.USER_LNAME, role: u.USER_ROLE, address: u.USER_ADDRESS };
  res.json(req.session.user);
}));
app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get('/api/me', need(), (req, res) => res.json(req.session.user));

// ---------- lookups (any logged-in user) ----------
app.get('/api/categories', need(), wrap(async (req, res) =>
  res.json((await pool.query('SELECT * FROM WASTE_CATEGORY ORDER BY CAT_ID'))[0])));
app.get('/api/hubs', need(), wrap(async (req, res) =>         // DISPLAY: hub directory + live capacity
  res.json((await pool.query('SELECT * FROM RECYCLING_HUB ORDER BY HUB_ID'))[0])));
app.get('/api/drivers', need('Admin'), wrap(async (req, res) =>
  res.json((await pool.query("SELECT USER_ID, CONCAT(USER_FNAME,' ',USER_LNAME) AS NAME FROM USER WHERE USER_ROLE='Driver' AND ACCOUNT_STATUS='Active'"))[0])));

// ---------- pickup requests ----------
function cleanRequest(b) {
  const r = { cat: +b.catId, date: b.date, slot: b.slot, weight: Number(b.weight), address: (b.address || '').trim() };
  if (!r.cat || !r.date || !r.address) throw fail(400, 'Category, date and address are required.');
  if (r.date < today()) throw fail(400, 'Pickup date cannot be in the past.');
  if (!['Morning', 'Afternoon'].includes(r.slot)) throw fail(400, 'Choose Morning or Afternoon.');
  if (!(r.weight >= 0.5 && r.weight <= 5000)) throw fail(400, 'Weight must be between 0.50 and 5000 kg.');
  return r;
}
async function slotFull(date, slot, excludeId = 0) {          // "Is slot available in database?"
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) n FROM PICKUP_REQUEST WHERE PREFERRED_DATE=? AND TIME_SLOT=? AND REQ_STATUS IN ('Pending','Approved','In-Transit') AND REQ_ID<>?",
    [date, slot, excludeId]);
  return n >= MAX_PER_SLOT;
}

// 2. DISPLAY - joins 6 tables; each role only sees its own rows
app.get('/api/requests', need(), wrap(async (req, res) => {
  const u = req.session.user;
  const where = u.role === 'Resident' ? 'WHERE r.USER_ID=?' : u.role === 'Driver' ? 'WHERE cr.DRIVER_ID=?' : 'WHERE ?=?';
  const params = u.role === 'Admin' ? [1, 1] : [u.id];
  const [rows] = await pool.query(`
    SELECT r.REQ_ID, r.CAT_ID, c.CAT_NAME, c.HAZARD_LEVEL, c.HANDLING_NOTES, r.HUB_ID, h.HUB_NAME, r.PICKUP_ADDRESS,
           r.PREFERRED_DATE, r.TIME_SLOT, r.EST_WEIGHT_KG, r.REQ_STATUS,
           CONCAT(u.USER_FNAME,' ',u.USER_LNAME) AS RESIDENT,
           CONCAT(d.USER_FNAME,' ',d.USER_LNAME) AS DRIVER, ra.STOP_SEQUENCE, cr.VEHICLE_PLATE,
           dv.ACTUAL_WEIGHT_KG, dv.COMPLIANCE_STATUS, dv.DIGITAL_PROOF_URL, dv.VERIFIED_AT
    FROM PICKUP_REQUEST r
    JOIN USER u ON u.USER_ID = r.USER_ID
    JOIN WASTE_CATEGORY c ON c.CAT_ID = r.CAT_ID
    LEFT JOIN RECYCLING_HUB h ON h.HUB_ID = r.HUB_ID
    LEFT JOIN ROUTE_ASSIGNMENT ra ON ra.REQ_ID = r.REQ_ID
    LEFT JOIN COLLECTION_ROUTE cr ON cr.ROUTE_ID = ra.ROUTE_ID
    LEFT JOIN USER d ON d.USER_ID = cr.DRIVER_ID
    LEFT JOIN DISPOSAL_VERIFICATION dv ON dv.REQ_ID = r.REQ_ID
    ${where} ORDER BY r.REQ_ID DESC`, params);
  res.json(rows);
}));

// 1. DATA ENTRY - resident submits a new pickup request (INSERT)
app.post('/api/requests', need('Resident'), wrap(async (req, res) => {
  const r = cleanRequest(req.body);
  if (await slotFull(r.date, r.slot)) throw fail(409, 'That time slot is already full. Please pick another.');
  const [ins] = await pool.query(
    "INSERT INTO PICKUP_REQUEST (USER_ID,CAT_ID,PICKUP_ADDRESS,PREFERRED_DATE,TIME_SLOT,EST_WEIGHT_KG,REQ_STATUS) VALUES (?,?,?,?,?,?,'Pending')",
    [req.session.user.id, r.cat, r.address, r.date, r.slot, r.weight]);
  res.json({ ok: true, reqId: ins.insertId });
}));

// 3a. UPDATE - resident edits their own PENDING request (UPDATE)
app.put('/api/requests/:id', need('Resident'), wrap(async (req, res) => {
  const r = cleanRequest(req.body);
  if (await slotFull(r.date, r.slot, +req.params.id)) throw fail(409, 'That time slot is already full. Please pick another.');
  const [upd] = await pool.query(
    "UPDATE PICKUP_REQUEST SET CAT_ID=?,PICKUP_ADDRESS=?,PREFERRED_DATE=?,TIME_SLOT=?,EST_WEIGHT_KG=? WHERE REQ_ID=? AND USER_ID=? AND REQ_STATUS='Pending'",
    [r.cat, r.address, r.date, r.slot, r.weight, req.params.id, req.session.user.id]);
  if (!upd.affectedRows) throw fail(409, 'Only your own Pending requests can be edited.');
  res.json({ ok: true });
}));

// 3b. DELETE - resident deletes their own PENDING request (DELETE)
app.delete('/api/requests/:id', need('Resident'), wrap(async (req, res) => {
  const [del] = await pool.query("DELETE FROM PICKUP_REQUEST WHERE REQ_ID=? AND USER_ID=? AND REQ_STATUS='Pending'",
    [req.params.id, req.session.user.id]);
  if (!del.affectedRows) throw fail(409, 'Only your own Pending requests can be deleted.');
  res.json({ ok: true });
}));

// ---------- ADMIN: approve + assign a driver (multi-table transaction) ----------
app.post('/api/admin/assign', need('Admin'), wrap(async (req, res) => {
  const { reqId, driverId, hubId, plate } = req.body;
  if (!/^[A-Za-z]{3}-\d{4}$/.test(plate || '')) throw fail(400, 'Plate number must look like ABC-1234.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[r]] = await conn.query('SELECT * FROM PICKUP_REQUEST WHERE REQ_ID=? FOR UPDATE', [reqId]);
    if (!r || r.REQ_STATUS !== 'Pending') throw fail(409, 'This request is not Pending anymore.');
    const [[d]] = await conn.query("SELECT 1 x FROM USER WHERE USER_ID=? AND USER_ROLE='Driver' AND ACCOUNT_STATUS='Active'", [driverId]);
    if (!d) throw fail(400, 'Choose a valid driver.');
    const [[h]] = await conn.query('SELECT HUB_STATUS FROM RECYCLING_HUB WHERE HUB_ID=?', [hubId]);
    if (!h || ['Full', 'Closed'].includes(h.HUB_STATUS)) throw fail(409, 'That hub is Full or Closed. Choose another hub.');
    const [[route]] = await conn.query("SELECT ROUTE_ID FROM COLLECTION_ROUTE WHERE DRIVER_ID=? AND ROUTE_DATE=? AND ROUTE_STATUS='Scheduled'", [driverId, r.PREFERRED_DATE]);
    const routeId = route ? route.ROUTE_ID : (await conn.query(
      "INSERT INTO COLLECTION_ROUTE (DRIVER_ID,ROUTE_DATE,VEHICLE_PLATE) VALUES (?,?,?)", [driverId, r.PREFERRED_DATE, plate.toUpperCase()]))[0].insertId;
    const [[{ seq }]] = await conn.query('SELECT COALESCE(MAX(STOP_SEQUENCE),0)+1 seq FROM ROUTE_ASSIGNMENT WHERE ROUTE_ID=?', [routeId]);
    await conn.query('INSERT INTO ROUTE_ASSIGNMENT (ROUTE_ID,REQ_ID,STOP_SEQUENCE) VALUES (?,?,?)', [routeId, reqId, seq]);
    await conn.query("UPDATE PICKUP_REQUEST SET REQ_STATUS='Approved', HUB_ID=? WHERE REQ_ID=?", [hubId, reqId]);
    await conn.commit();
    res.json({ ok: true });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

// ---------- 4. TRANSACTION: driver completes pickup + hub drop-off ----------
// Touches 5 tables atomically. If ANY step fails (e.g. hub would overflow) everything is ROLLED BACK.
app.post('/api/driver/complete', need('Driver'), wrap(async (req, res) => {
  const { reqId, hubId, weight, compliance, notes } = req.body;
  const w = Number(weight);
  if (!(w >= 0.1 && w <= 5000)) throw fail(400, 'Actual weight must be between 0.10 and 5000 kg.');
  if (!['Verified', 'Flagged'].includes(compliance)) throw fail(400, 'Choose Verified or Flagged.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();                                         // BEGIN
    const [[a]] = await conn.query(
      `SELECT ra.ROUTE_ID, r.REQ_STATUS FROM ROUTE_ASSIGNMENT ra
       JOIN COLLECTION_ROUTE cr ON cr.ROUTE_ID=ra.ROUTE_ID JOIN PICKUP_REQUEST r ON r.REQ_ID=ra.REQ_ID
       WHERE ra.REQ_ID=? AND cr.DRIVER_ID=? FOR UPDATE`, [reqId, req.session.user.id]);
    if (!a || !['Approved', 'In-Transit'].includes(a.REQ_STATUS)) throw fail(409, 'This is not an open job assigned to you.');

    // Step 1: DISPOSAL_VERIFICATION  <- digital proof for the resident
    await conn.query(
      "INSERT INTO DISPOSAL_VERIFICATION (REQ_ID,HUB_ID,VERIFIED_AT,ACTUAL_WEIGHT_KG,COMPLIANCE_STATUS,DIGITAL_PROOF_URL) VALUES (?,?,NOW(),?,?,?)",
      [reqId, hubId, w, compliance, 'https://ecodump.local/proof/REQ-' + reqId]);
    // Step 2: PICKUP_REQUEST  -> Completed (resident sees it)
    await conn.query("UPDATE PICKUP_REQUEST SET REQ_STATUS='Completed', HUB_ID=? WHERE REQ_ID=?", [hubId, reqId]);
    // Step 3: ROUTE_ASSIGNMENT -> pickup time + driver notes
    await conn.query('UPDATE ROUTE_ASSIGNMENT SET PICKUP_TIMESTAMP=NOW(), DRIVER_NOTES=? WHERE REQ_ID=?', [(notes || '').slice(0, 200) || null, reqId]);
    // Step 4: RECYCLING_HUB -> add load, refresh status. Capacity check can fail => rollback steps 1-3
    const [[h]] = await conn.query('SELECT MAX_CAPACITY_KG, CURRENT_LOAD_KG, HUB_STATUS FROM RECYCLING_HUB WHERE HUB_ID=? FOR UPDATE', [hubId]);
    if (!h || h.HUB_STATUS === 'Closed') throw fail(409, 'That hub is closed.');
    const load = Number(h.CURRENT_LOAD_KG) + w, max = Number(h.MAX_CAPACITY_KG);
    if (load > max) throw fail(409, `Hub capacity exceeded (only ${(max - h.CURRENT_LOAD_KG).toFixed(2)} kg free). Transaction rolled back - choose another hub.`);
    const status = load >= max ? 'Full' : load >= max * 0.8 ? 'Near Full' : 'Open';
    await conn.query('UPDATE RECYCLING_HUB SET CURRENT_LOAD_KG=?, HUB_STATUS=? WHERE HUB_ID=?', [load, status, hubId]);
    // Step 5: COLLECTION_ROUTE -> Active, or Completed when every stop is done
    await conn.query(
      `UPDATE COLLECTION_ROUTE SET ROUTE_STATUS = IF((SELECT COUNT(*) FROM ROUTE_ASSIGNMENT WHERE ROUTE_ID=? AND PICKUP_TIMESTAMP IS NULL)=0,'Completed','Active')
       WHERE ROUTE_ID=?`, [a.ROUTE_ID, a.ROUTE_ID]);
    await conn.commit();                                                   // COMMIT
    res.json({ ok: true, hubStatus: status });
  } catch (e) { await conn.rollback(); throw e; }                          // ROLLBACK
  finally { conn.release(); }
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`EcoDump running at http://localhost:${PORT}`));
