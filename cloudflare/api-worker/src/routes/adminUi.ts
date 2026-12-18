import type { RequestContext } from "../types.js";

export async function handleAdminDashboardPage(ctx: RequestContext): Promise<Response> {
  const hasSecret = Boolean(ctx.env.ADMIN_SECRET ?? ctx.env.JWT_SECRET);
  const hasPrimaryBucket = ctx.engine.accountManager.getAll().length > 0;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Super App · Multi-R2 Storage & Overflow Console</title>
  <style>
    :root { --bg:#0b1220; --card:#131d33; --border:#253558; --text:#e8eefc; --muted:#9fb0d3; --accent:#4fa3ff; --ok:#2dd4bf; --warn:#fbbf24; --err:#f87171; }
    *{box-sizing:border-box} body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--text);line-height:1.45}
    .wrap{max-width:1080px;margin:0 auto;padding:24px}
    h1{margin:0 0 6px;font-size:24px} h2{margin:0 0 12px;font-size:17px}
    .muted{color:var(--muted);font-size:13px}
    .card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:16px}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:16px}
    .stat{background:#0e172a;border:1px solid var(--border);border-radius:12px;padding:14px}
    .stat .v{font-size:20px;font-weight:700;margin-top:4px}
    label{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}
    input,select{width:100%;padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:#0b1220;color:var(--text);font-size:14px}
    .form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
    button{cursor:pointer;border:0;border-radius:8px;padding:9px 14px;font-weight:600;font-size:13px;background:var(--accent);color:#041226}
    button.sec{background:#233252;color:var(--text)}
    button.danger{background:#5a1d28;color:#ffd3d9}
    button:disabled{opacity:.5;cursor:not-allowed}
    .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .bar{height:10px;background:#09101d;border-radius:999px;overflow:hidden;border:1px solid var(--border);margin:8px 0}
    .fill{height:100%;background:linear-gradient(90deg,var(--ok),var(--accent));transition:width .25s}
    .pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700}
    .HEALTHY{background:#0d3b38;color:var(--ok)} .FULL{background:#47340d;color:var(--warn)} .UNHEALTHY,.DISABLED{background:#47161e;color:var(--err)}
    .alert{padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:13px;border:1px solid}
    .alert.warn{background:#2a200b;border-color:#785712;color:#fde68a}
    .alert.ok{background:#0a2c29;border-color:#135c54;color:#99f6e4}
    .alert.err{background:#2d1016;border-color:#7f1d1d;color:#fecaca}
    code{background:#0b1220;padding:2px 6px;border-radius:5px;font-size:12px}
  </style>
</head>
<body>
<div class="wrap">
  <div class="row" style="justify-content:space-between;margin-bottom:14px">
    <div>
      <h1>Multi-R2 Storage &amp; Auto-Overflow Console</h1>
      <div class="muted">Manage multiple Cloudflare R2 accounts, per-bucket quotas, and automatic overflow directly from Cloudflare Workers (Zero D1 / Zero CLI).</div>
    </div>
    <span class="pill ${hasPrimaryBucket ? "HEALTHY" : "UNHEALTHY"}">${hasPrimaryBucket ? "PRIMARY R2 CONNECTED" : "SETUP REQUIRED"}</span>
  </div>

  ${!hasSecret ? `<div class="alert warn"><strong>Step 1:</strong> In Cloudflare Dashboard → Worker → <b>Settings → Variables and Secrets</b>, add <code>ADMIN_SECRET</code> and <code>JWT_SECRET</code>.</div>` : ""}
  ${!hasPrimaryBucket ? `<div class="alert warn"><strong>Step 2:</strong> Bind at least one primary R2 bucket in Cloudflare Dashboard → Worker → <b>Settings → Bindings → Add → R2 bucket</b> named <code>R2_PRIMARY</code> (or add <code>R2_1_*</code> secrets), then refresh this page.</div>` : ""}

  <div class="card">
    <h2>1. Unlock Console</h2>
    <div class="row">
      <div style="flex:1;min-width:240px">
        <label>Admin Secret (ADMIN_SECRET or JWT_SECRET)</label>
        <input id="adminSecret" type="password" placeholder="Enter your Worker ADMIN_SECRET" />
      </div>
      <div style="padding-top:18px" class="row">
        <button onclick="unlock()">Connect &amp; Load Buckets</button>
        <button class="sec" onclick="testHealth()">Test All Health</button>
        <button class="sec" onclick="reconcileAll()">Reconcile Usage</button>
      </div>
    </div>
    <div id="msg" style="margin-top:10px"></div>
  </div>

  <div class="grid" id="summaryGrid">
    <div class="stat"><div class="muted">Connected Buckets</div><div class="v" id="stCount">-</div></div>
    <div class="stat"><div class="muted">Total Quota</div><div class="v" id="stMax">-</div></div>
    <div class="stat"><div class="muted">Used Space</div><div class="v" id="stUsed">-</div></div>
    <div class="stat"><div class="muted">Available Space</div><div class="v" id="stAvail">-</div></div>
  </div>

  <div class="card">
    <h2>2. Connected R2 Accounts &amp; Per-Bucket Quotas (Auto-Overflow Order)</h2>
    <div class="muted" style="margin-bottom:10px">When a bucket reaches its configured quota, new uploads automatically overflow into the next healthy bucket by priority.</div>
    <div id="bucketsList" class="muted">Unlock console to view buckets.</div>
  </div>

  <div class="card">
    <h2>3. Add / Connect R2 Bucket from Any Cloudflare Account</h2>
    <div class="form-grid">
      <div><label>Cloudflare Account ID</label><input id="fAccountId" placeholder="e.g. 9f3a...12cd" /></div>
      <div><label>Bucket Name</label><input id="fBucketName" placeholder="e.g. superapp-r2-02" /></div>
      <div><label>R2 Access Key ID</label><input id="fAccessKey" placeholder="R2 S3 Access Key ID" /></div>
      <div><label>R2 Secret Access Key</label><input id="fSecretKey" type="password" placeholder="R2 S3 Secret Access Key" /></div>
      <div>
        <label>Bucket Quota Value</label>
        <input id="fQuotaVal" type="number" step="0.01" value="9" />
      </div>
      <div>
        <label>Quota Unit</label>
        <select id="fQuotaUnit">
          <option value="GB" selected>GB (e.g. 9 GB)</option>
          <option value="MB">MB (e.g. 5 MB for overflow testing)</option>
        </select>
      </div>
      <div><label>Priority (lower = filled first)</label><input id="fPriority" type="number" value="2" /></div>
    </div>
    <div class="row" style="margin-top:12px">
      <button onclick="addAccount()">Verify &amp; Save R2 Account</button>
    </div>
  </div>

  <div class="card">
    <h2>4. Live Test Upload &amp; Auto-Overflow Simulator</h2>
    <div class="row">
      <div style="width:180px">
        <label>Test File Size (MB)</label>
        <input id="simMb" type="number" step="0.5" value="2" />
      </div>
      <div style="padding-top:18px">
        <button onclick="simulateUpload()">Upload Test Object Now</button>
      </div>
    </div>
    <div id="simResult" class="muted" style="margin-top:10px"></div>
  </div>
</div>

<script>
const saved = sessionStorage.getItem('superapp_admin_secret');
if (saved) document.getElementById('adminSecret').value = saved;

function fmt(bytes){
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes/1024).toFixed(1) + ' KB';
  if (bytes < 1073741824) return (bytes/1048576).toFixed(2) + ' MB';
  return (bytes/1073741824).toFixed(2) + ' GB';
}

function secret(){
  const s = document.getElementById('adminSecret').value.trim();
  if (s) sessionStorage.setItem('superapp_admin_secret', s);
  return s;
}

function showMsg(text, kind='ok'){
  document.getElementById('msg').innerHTML = '<div class="alert ' + kind + '">' + text + '</div>';
}

async function api(path, method='GET', body){
  const res = await fetch(path, {
    method,
    headers: { 'content-type':'application/json', 'x-admin-secret': secret() },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  if (!data.success) throw new Error(data.error?.message || 'Request failed');
  return data.data;
}

function renderOverview(ov){
  document.getElementById('stCount').textContent = ov.buckets.length;
  document.getElementById('stMax').textContent = fmt(ov.totalMaxBytes);
  document.getElementById('stUsed').textContent = fmt(ov.totalUsedBytes);
  document.getElementById('stAvail').textContent = fmt(ov.totalAvailableBytes);

  if (!ov.buckets.length) {
    document.getElementById('bucketsList').innerHTML = '<div class="muted">No buckets configured yet.</div>';
    return;
  }

  document.getElementById('bucketsList').innerHTML = ov.buckets.map((b, idx) => {
    const pct = b.maxBytes > 0 ? Math.min(100, ((b.usedBytes + b.reservedBytes) / b.maxBytes) * 100) : 0;
    const keyId = 'q_' + idx;
    const unitId = 'u_' + idx;
    return \`
      <div class="stat" style="margin-bottom:10px">
        <div class="row" style="justify-content:space-between">
          <div>
            <strong>#\${idx+1} · \${b.accountId} / \${b.bucketName}</strong>
            <span class="pill \${b.health}">\${b.health}</span>
            <span class="muted"> · Priority: \${b.priority} · Objects: \${b.objectCount}</span>
          </div>
          <div class="row">
            <input id="\${keyId}" type="number" step="0.01" value="\${(b.maxBytes >= 1073741824 ? (b.maxBytes/1073741824).toFixed(2) : (b.maxBytes/1048576).toFixed(2))}" style="width:90px" />
            <select id="\${unitId}" style="width:74px">
              <option value="GB" \${b.maxBytes >= 1073741824 ? 'selected' : ''}>GB</option>
              <option value="MB" \${b.maxBytes < 1073741824 ? 'selected' : ''}>MB</option>
            </select>
            <button class="sec" onclick="saveQuota('\${b.accountId}','\${b.bucketName}','\${keyId}','\${unitId}',\${b.enabled})">Set Quota</button>
            <button class="sec" onclick="toggleBucket('\${b.accountId}','\${b.bucketName}',\${!b.enabled})">\${b.enabled ? 'Disable' : 'Enable'}</button>
            <button class="danger" onclick="removeBucket('\${b.accountId}','\${b.bucketName}')">Remove</button>
          </div>
        </div>
        <div class="bar"><div class="fill" style="width:\${pct.toFixed(1)}%"></div></div>
        <div class="muted">Used: \${fmt(b.usedBytes)} · Reserved: \${fmt(b.reservedBytes)} · Available: \${fmt(b.availableBytes)} · Quota: \${fmt(b.maxBytes)} (\${pct.toFixed(1)}%)</div>
      </div>\`;
  }).join('');
}

async function unlock(){
  try {
    const ov = await api('/v1/admin/status');
    renderOverview(ov);
    showMsg('Connected to Cloudflare Worker R2 Storage Engine.', 'ok');
  } catch (e) { showMsg(e.message, 'err'); }
}

async function addAccount(){
  try {
    const val = Number(document.getElementById('fQuotaVal').value);
    const unit = document.getElementById('fQuotaUnit').value;
    const payload = {
      accountId: document.getElementById('fAccountId').value.trim(),
      bucketName: document.getElementById('fBucketName').value.trim(),
      accessKeyId: document.getElementById('fAccessKey').value.trim(),
      secretAccessKey: document.getElementById('fSecretKey').value.trim(),
      priority: Number(document.getElementById('fPriority').value || 10),
      enabled: true
    };
    if (unit === 'MB') payload.quotaMb = val; else payload.quotaGb = val;
    const ov = await api('/v1/admin/accounts', 'POST', payload);
    renderOverview(ov);
    showMsg('R2 bucket verified, encrypted in R2 registry, and added to auto-overflow pool!', 'ok');
  } catch (e) { showMsg(e.message, 'err'); }
}

async function saveQuota(accountId, bucketName, qId, uId, enabled){
  try {
    const val = Number(document.getElementById(qId).value);
    const unit = document.getElementById(uId).value;
    const payload = { accountId, bucketName, enabled };
    if (unit === 'MB') payload.quotaMb = val; else payload.quotaGb = val;
    const ov = await api('/v1/admin/accounts/quota', 'PATCH', payload);
    renderOverview(ov);
    showMsg('Updated quota for ' + accountId + '/' + bucketName, 'ok');
  } catch (e) { showMsg(e.message, 'err'); }
}

async function toggleBucket(accountId, bucketName, enabled){
  try {
    const ov = await api('/v1/admin/accounts/quota', 'PATCH', { accountId, bucketName, enabled });
    renderOverview(ov);
    showMsg((enabled ? 'Enabled ' : 'Disabled ') + accountId + '/' + bucketName, 'ok');
  } catch (e) { showMsg(e.message, 'err'); }
}

async function removeBucket(accountId, bucketName){
  try {
    await api('/v1/admin/accounts', 'DELETE', { accountId, bucketName });
    await unlock();
    showMsg('Removed ' + accountId + '/' + bucketName + ' from dynamic registry.', 'ok');
  } catch (e) { showMsg(e.message, 'err'); }
}

async function testHealth(){
  try {
    const res = await api('/v1/admin/accounts/test', 'POST', {});
    showMsg('Health check complete: ' + res.results.map(r => r.bucketName + '=' + r.status).join(', '), 'ok');
    await unlock();
  } catch (e) { showMsg(e.message, 'err'); }
}

async function reconcileAll(){
  try {
    const res = await fetch('/v1/storage/reconcile', { method:'POST', headers:{ 'x-admin-secret': secret(), 'authorization': 'Bearer ' + secret() }});
    showMsg('Reconciliation finished (status ' + res.status + ').', 'ok');
    await unlock();
  } catch (e) { showMsg(e.message, 'err'); }
}

async function simulateUpload(){
  try {
    const mb = Number(document.getElementById('simMb').value || 1);
    const res = await api('/v1/admin/simulate-upload', 'POST', { sizeBytes: Math.round(mb * 1048576) });
    renderOverview(res.overview);
    document.getElementById('simResult').innerHTML = '<div class="alert ok">Stored <b>' + res.uploaded.fileName + '</b> (' + fmt(res.uploaded.sizeBytes) + ') into <b>' + res.uploaded.accountId + ' / ' + res.uploaded.bucketName + '</b></div>';
  } catch (e) {
    document.getElementById('simResult').innerHTML = '<div class="alert err">' + e.message + '</div>';
  }
}

if (saved) unlock();
</script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}
