
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const badge = s => `<span class="badge ${esc(String(s).replace(/\W/g, ''))}">${esc(s)}</span>`;
let me, cats = [], hubs = [], reqs = [], drivers = [];

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = 'index.html'; throw new Error('Please log in.'); }
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  setTimeout(() => t.className = '', 3200);
}
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };   // show errors as toast

// ---------- reusable pieces ----------
const opts = (arr, val, label, sel) => arr.map(x => `<option value="${x[val]}" ${x[val] == sel ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
const catOpts = sel => opts(cats, 'CAT_ID', c => `${c.CAT_NAME} (${c.HAZARD_LEVEL} hazard)`, sel);
const dateStr = d => d.toISOString().slice(0, 10);
const minDate = () => dateStr(new Date(Date.now() - new Date().getTimezoneOffset() * 60000));

function hubTable() {
  return `<h2>📍 Hub Directory &amp; Live Capacity</h2><table><tr><th>Hub</th><th>Address</th><th>Hours</th><th>Capacity</th><th>Status</th></tr>
  ${hubs.map(h => { const p = Math.min(100, Math.round(h.CURRENT_LOAD_KG / h.MAX_CAPACITY_KG * 100));
    return `<tr><td><b>${esc(h.HUB_NAME)}</b></td><td>${esc(h.HUB_ADDRESS)}<br><a class="hint" target="_blank" href="https://www.google.com/maps?q=${h.LATITUDE},${h.LONGITUDE}">View on map</a></td>
    <td>${esc(h.OPERATING_HOURS)}</td><td><div class="bar"><i style="width:${p}%"></i></div><span class="hint">${h.CURRENT_LOAD_KG} / ${h.MAX_CAPACITY_KG} kg (${p}%)</span></td><td>${badge(h.HUB_STATUS)}</td></tr>`; }).join('')}</table>`;
}
function openDialog(html, onSubmit) {
  $('#dlgForm').innerHTML = html + `<div class="acts"><button type="button" class="sec" id="dlgCancel">Cancel</button><button>Save</button></div>`;
  $('#dlgCancel').onclick = () => $('#dlg').close();
  $('#dlgForm').onsubmit = run(async e => { e.preventDefault(); await onSubmit(); $('#dlg').close(); await load(); });
  $('#dlg').showModal();
}

// ---------- RESIDENT ----------
function residentView() {
  $('#app').innerHTML = `
  <div class="card"><h2>📅 Request a Pickup</h2>
    <form id="reqForm"><div class="row">
      <div><label>Waste category</label><select id="catId">${catOpts()}</select></div>
      <div><label>Estimated weight (kg)</label><input id="weight" type="number" step="0.01" min="0.5" max="5000" required></div>
      <div><label>Preferred date</label><input id="date" type="date" min="${minDate()}" required></div>
      <div><label>Time slot</label><select id="slot"><option value="Morning">Morning (8:00 AM - 12:00 PM)</option><option value="Afternoon">Afternoon (1:00 PM - 5:00 PM)</option></select></div>
    </div><label>Pickup address</label><input id="address" value="${esc(me.address)}" required>
    <p class="hint" id="catNote"></p>
    <button class="full">Submit Request</button></form></div>
  <div class="card"><h2>🗂️ My Requests</h2><div id="list"></div></div>
  <div class="card">${hubTable()}</div>`;
  const note = () => { const c = cats.find(x => x.CAT_ID == $('#catId').value); $('#catNote').textContent = c ? '⚠️ ' + c.HANDLING_NOTES : ''; };
  $('#catId').onchange = note; note();
  $('#reqForm').onsubmit = run(async e => {                                   // DATA ENTRY
    e.preventDefault();
    const d = await api('/api/requests', 'POST', { catId: $('#catId').value, weight: $('#weight').value, date: $('#date').value, slot: $('#slot').value, address: $('#address').value });
    toast('Request #' + d.reqId + ' submitted!'); await load();
  });
  $('#list').innerHTML = reqs.length ? `<table><tr><th>#</th><th>Waste</th><th>When</th><th>Est. kg</th><th>Status</th><th>Details</th><th></th></tr>
    ${reqs.map(r => `<tr><td>${r.REQ_ID}</td><td>${esc(r.CAT_NAME)} ${badge(r.HAZARD_LEVEL)}</td><td>${r.PREFERRED_DATE}<br>${r.TIME_SLOT}</td><td>${r.EST_WEIGHT_KG}</td><td>${badge(r.REQ_STATUS)}</td>
    <td>${r.DRIVER ? `Driver: ${esc(r.DRIVER)} (${esc(r.VEHICLE_PLATE)})<br>` : ''}${r.HUB_NAME ? `Hub: ${esc(r.HUB_NAME)}<br>` : ''}
      ${r.REQ_STATUS === 'Completed' ? `✅ ${r.ACTUAL_WEIGHT_KG} kg ${badge(r.COMPLIANCE_STATUS)}<br><a target="_blank" href="${esc(r.DIGITAL_PROOF_URL)}">Digital proof</a>` : ''}</td>
    <td>${r.REQ_STATUS === 'Pending' ? `<button class="sm sec" onclick="editReq(${r.REQ_ID})">Edit</button> <button class="sm danger" onclick="delReq(${r.REQ_ID})">Delete</button>` : ''}</td></tr>`).join('')}</table>`
    : '<p class="mut">No requests yet. Submit your first pickup above.</p>';
}
window.editReq = id => {                                                      // UPDATE
  const r = reqs.find(x => x.REQ_ID === id);
  openDialog(`<h3>Edit request #${id}</h3>
    <label>Waste category</label><select id="eCat">${catOpts(r.CAT_ID)}</select>
    <div class="row"><div><label>Date</label><input id="eDate" type="date" min="${minDate()}" value="${r.PREFERRED_DATE}" required></div>
    <div><label>Time slot</label><select id="eSlot"><option ${r.TIME_SLOT === 'Morning' ? 'selected' : ''}>Morning</option><option ${r.TIME_SLOT === 'Afternoon' ? 'selected' : ''}>Afternoon</option></select></div></div>
    <label>Estimated weight (kg)</label><input id="eWeight" type="number" step="0.01" min="0.5" max="5000" value="${r.EST_WEIGHT_KG}" required>
    <label>Pickup address</label><input id="eAddr" value="${esc(r.PICKUP_ADDRESS)}" required>`,
    async () => { await api('/api/requests/' + id, 'PUT', { catId: $('#eCat').value, date: $('#eDate').value, slot: $('#eSlot').value, weight: $('#eWeight').value, address: $('#eAddr').value }); toast('Request updated.'); });
};
window.delReq = run(async id => {                                             // DELETE
  if (!confirm('Delete request #' + id + '? This cannot be undone.')) return;
  await api('/api/requests/' + id, 'DELETE'); toast('Request deleted.'); await load();
});

// ---------- DRIVER ----------
function driverView() {
  const open = reqs.filter(r => r.REQ_STATUS === 'Approved' || r.REQ_STATUS === 'In-Transit');
  $('#app').innerHTML = `
  <div class="stats"><div class="stat"><b>${open.length}</b>Open pickups</div><div class="stat"><b>${reqs.filter(r => r.REQ_STATUS === 'Completed').length}</b>Completed</div></div>
  <div class="card"><h2>🚚 My Assigned Pickups</h2>${reqs.length ? `<table><tr><th>Stop</th><th>Resident</th><th>Address</th><th>Waste</th><th>When</th><th>Est. kg</th><th>Target hub</th><th>Status</th><th></th></tr>
    ${reqs.map(r => `<tr><td>${r.STOP_SEQUENCE ?? '-'}</td><td>${esc(r.RESIDENT)}</td><td>${esc(r.PICKUP_ADDRESS)}</td>
    <td>${esc(r.CAT_NAME)} ${badge(r.HAZARD_LEVEL)}<br><span class="hint">${esc(r.HANDLING_NOTES)}</span></td><td>${r.PREFERRED_DATE}<br>${r.TIME_SLOT}</td><td>${r.EST_WEIGHT_KG}</td>
    <td>${esc(r.HUB_NAME)}</td><td>${badge(r.REQ_STATUS)}</td>
    <td>${r.REQ_STATUS === 'Approved' ? `<button class="sm" onclick="completeJob(${r.REQ_ID})">Complete pickup</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="mut">No assigned pickups yet. Wait for the admin to assign one.</p>'}</div>
  <div class="card">${hubTable()}</div>`;
}
window.completeJob = id => {                                                  // TRANSACTION
  const r = reqs.find(x => x.REQ_ID === id);
  openDialog(`<h3>Complete pickup #${id}</h3><p class="hint">Records the proof, completes the request, logs the stop, adds the load to the hub and updates the route - all in one database transaction.</p>
    <label>Drop-off hub</label><select id="cHub">${opts(hubs.filter(h => h.HUB_STATUS !== 'Closed'), 'HUB_ID', h => `${h.HUB_NAME} - ${(h.MAX_CAPACITY_KG - h.CURRENT_LOAD_KG).toFixed(2)} kg free [${h.HUB_STATUS}]`, r.HUB_ID)}</select>
    <div class="row"><div><label>Actual weight (kg)</label><input id="cW" type="number" step="0.01" min="0.1" max="5000" value="${r.EST_WEIGHT_KG}" required></div>
    <div><label>Compliance</label><select id="cC"><option>Verified</option><option>Flagged</option></select></div></div>
    <label>Inspection notes (optional)</label><input id="cN" maxlength="200">`,
    async () => { const d = await api('/api/driver/complete', 'POST', { reqId: id, hubId: $('#cHub').value, weight: $('#cW').value, compliance: $('#cC').value, notes: $('#cN').value }); toast('Pickup completed. Hub is now ' + d.hubStatus + '.'); });
};

// ---------- ADMIN ----------
function adminView() {
  const n = s => reqs.filter(r => r.REQ_STATUS === s).length;
  $('#app').innerHTML = `
  <div class="stats"><div class="stat"><b>${reqs.length}</b>Total requests</div><div class="stat"><b>${n('Pending')}</b>Pending</div><div class="stat"><b>${n('Approved')}</b>Approved</div>
    <div class="stat"><b>${n('Completed')}</b>Completed</div><div class="stat"><b>${hubs.filter(h => h.HUB_STATUS === 'Near Full' || h.HUB_STATUS === 'Full').length}</b>Hubs near/at capacity</div></div>
  <div class="card"><h2>🧑‍💼 All Pickup Requests</h2><table><tr><th>#</th><th>Resident</th><th>Waste</th><th>When</th><th>Est. kg</th><th>Status</th><th>Driver / Hub</th><th></th></tr>
    ${reqs.map(r => `<tr><td>${r.REQ_ID}</td><td>${esc(r.RESIDENT)}<br><span class="hint">${esc(r.PICKUP_ADDRESS)}</span></td><td>${esc(r.CAT_NAME)} ${badge(r.HAZARD_LEVEL)}</td>
    <td>${r.PREFERRED_DATE}<br>${r.TIME_SLOT}</td><td>${r.EST_WEIGHT_KG}</td><td>${badge(r.REQ_STATUS)}</td><td>${esc(r.DRIVER || '-')}<br>${esc(r.HUB_NAME || '')}</td>
    <td>${r.REQ_STATUS === 'Pending' ? `<button class="sm" onclick="assignJob(${r.REQ_ID})">Approve &amp; assign</button>` : ''}</td></tr>`).join('')}</table></div>
  <div class="card">${hubTable()}</div>`;
}
window.assignJob = id => {
  openDialog(`<h3>Approve &amp; assign request #${id}</h3>
    <label>Driver</label><select id="aDrv">${opts(drivers, 'USER_ID', d => d.NAME)}</select>
    <label>Destination hub</label><select id="aHub">${opts(hubs.filter(h => h.HUB_STATUS === 'Open' || h.HUB_STATUS === 'Near Full'), 'HUB_ID', h => `${h.HUB_NAME} [${h.HUB_STATUS}]`)}</select>
    <label>Truck plate (only used if the driver has no route that day)</label><input id="aPlate" value="ECO-1001" maxlength="8">`,
    async () => { await api('/api/admin/assign', 'POST', { reqId: id, driverId: $('#aDrv').value, hubId: $('#aHub').value, plate: $('#aPlate').value }); toast('Request approved and assigned.'); });
};

// ---------- boot ----------
async function load() {
  [hubs, reqs] = await Promise.all([api('/api/hubs'), api('/api/requests')]);
  if (me.role === 'Resident') residentView(); else if (me.role === 'Driver') driverView(); else adminView();
}
(async () => {
  me = await api('/api/me');
  $('#who').textContent = `${me.name} · ${me.role}`;
  $('#logout').onclick = async () => { await api('/api/logout', 'POST'); location.href = 'index.html'; };
  cats = await api('/api/categories');
  if (me.role === 'Admin') drivers = await api('/api/drivers');
  await load();
})().catch(e => toast(e.message, true));
