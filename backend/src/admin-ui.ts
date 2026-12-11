const MIGRATION_SQL_SNIPPET = `-- 在 Supabase SQL Editor 执行一次即可持久化全局开关与账号封禁字段
alter table public.user_profiles add column if not exists is_disabled boolean not null default false;
alter table public.user_profiles add column if not exists admin_note text not null default '';

create table if not exists public.app_runtime_config (
  id text primary key default 'global',
  billing_enabled boolean not null default false,
  cloud_speech_enabled boolean not null default true,
  free_api_first boolean not null default true,
  free_tts_chars_limit integer not null default 50000 check (free_tts_chars_limit >= 0),
  free_asr_seconds_limit integer not null default 7200 check (free_asr_seconds_limit >= 0),
  notice_banner text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.app_runtime_config enable row level security;
insert into public.app_runtime_config (id, billing_enabled, cloud_speech_enabled, free_api_first, free_tts_chars_limit, free_asr_seconds_limit, notice_banner)
values ('global', false, true, true, 50000, 7200, '')
on conflict (id) do nothing;`;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderAdminControlPanelHtml(envLabel: string): string {
  const safeEnv = escapeHtml(envLabel);
  const safeSql = escapeHtml(MIGRATION_SQL_SNIPPET);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Shadolo 远程控制台 · Admin</title>
  <style>
    :root {
      --bg: #f6f8f7;
      --surface: #ffffff;
      --subtle: #ebf2f0;
      --border: rgba(30, 41, 59, 0.1);
      --text: #1e293b;
      --muted: #64748b;
      --mint: #2ec4b6;
      --mint-dark: #158076;
      --mint-soft: rgba(46, 196, 182, 0.14);
      --amber: #d97706;
      --amber-soft: rgba(245, 158, 11, 0.15);
      --rose: #e11d48;
      --rose-soft: rgba(225, 29, 72, 0.12);
      --green: #059669;
      --green-soft: rgba(16, 185, 129, 0.14);
      --radius: 16px;
      --shadow: 0 4px 16px rgba(15, 23, 42, 0.05);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 24px 20px 64px; }
    .hidden { display: none !important; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      padding: 20px;
    }
    .header {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; flex-wrap: wrap; margin-bottom: 20px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand-dot {
      width: 34px; height: 34px; border-radius: 12px; background: var(--mint);
      color: #fff; font-weight: 800; display: grid; place-items: center; font-size: 16px;
    }
    h1 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
    h2 { margin: 0 0 14px; font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
    .pill {
      display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px;
      border-radius: 999px; font-size: 12px; font-weight: 700;
      background: var(--subtle); color: var(--muted);
    }
    .pill.green { background: var(--green-soft); color: var(--green); }
    .pill.amber { background: var(--amber-soft); color: var(--amber); }
    .pill.rose { background: var(--rose-soft); color: var(--rose); }
    .pill.mint { background: var(--mint-soft); color: var(--mint-dark); }
    .btn {
      border: 1px solid var(--border); background: var(--surface); color: var(--text);
      padding: 8px 14px; border-radius: 10px; font-size: 13px; font-weight: 600;
      cursor: pointer; transition: opacity 0.15s, transform 0.08s;
    }
    .btn:hover { opacity: 0.9; }
    .btn:active { transform: translateY(1px); }
    .btn.primary { background: var(--mint); border-color: var(--mint); color: #fff; }
    .btn.danger { background: var(--rose-soft); border-color: transparent; color: var(--rose); }
    .btn.soft { background: var(--subtle); border-color: transparent; }
    .btn.sm { padding: 5px 10px; font-size: 12px; border-radius: 8px; }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    input, select, textarea {
      width: 100%; padding: 9px 12px; border-radius: 10px;
      border: 1px solid var(--border); background: #fff; color: var(--text);
      font-size: 13px; outline: none;
    }
    input:focus, select:focus { border-color: var(--mint); box-shadow: 0 0 0 3px var(--mint-soft); }
    .grid-4 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin-bottom: 18px; }
    .grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
    .stat-label { font-size: 12px; color: var(--muted); font-weight: 600; }
    .stat-val { font-size: 24px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .stat-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .toggle-box {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
      padding: 14px; border-radius: 12px; background: var(--subtle);
    }
    .switch {
      position: relative; width: 46px; height: 26px; flex: 0 0 46px; cursor: pointer;
    }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider {
      position: absolute; inset: 0; background: #cbd5e1; border-radius: 999px; transition: 0.2s;
    }
    .slider:before {
      content: ""; position: absolute; width: 20px; height: 20px; left: 3px; top: 3px;
      background: #fff; border-radius: 50%; transition: 0.2s; box-shadow: 0 1px 3px rgba(0,0,0,0.2);
    }
    .switch input:checked + .slider { background: var(--mint); }
    .switch input:checked + .slider:before { transform: translateX(20px); }
    .section { margin-bottom: 18px; }
    .toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px; }
    .toolbar > * { flex: 0 0 auto; }
    .toolbar .grow { flex: 1 1 220px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    th { font-size: 11.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .table-wrap { overflow-x: auto; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .muted { color: var(--muted); font-size: 12px; }
    .actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .alert {
      padding: 12px 14px; border-radius: 12px; background: var(--amber-soft);
      color: #92400e; font-size: 13px; margin-bottom: 16px;
    }
    .alert pre {
      background: rgba(255,255,255,0.75); padding: 10px; border-radius: 8px;
      overflow-x: auto; font-size: 11.5px; margin: 8px 0 0; color: var(--text);
    }
    .login-card { max-width: 420px; margin: 80px auto; }
    .toast {
      position: fixed; right: 20px; bottom: 20px; padding: 10px 16px; border-radius: 12px;
      background: #0f172a; color: #fff; font-size: 13px; font-weight: 600;
      box-shadow: 0 10px 25px rgba(0,0,0,0.2); z-index: 999;
    }
    .modal-backdrop {
      position: fixed; inset: 0; background: rgba(15, 23, 42, 0.45);
      display: grid; place-items: center; padding: 16px; z-index: 100;
    }
    .modal { max-width: 480px; width: 100%; }
    .field { margin-bottom: 12px; }
    .field label { display: block; font-size: 12px; font-weight: 700; color: var(--muted); margin-bottom: 5px; }
  </style>
</head>
<body>
  <div class="wrap">
    <!-- Login View -->
    <div id="loginView" class="card login-card">
      <div class="brand" style="margin-bottom:14px;">
        <div class="brand-dot">S</div>
        <div>
          <h1>Shadolo 远程控制台</h1>
          <div class="muted">环境：${safeEnv}</div>
        </div>
      </div>
      <p class="muted" style="margin:0 0 14px;">输入服务端配置的 <span class="mono">ADMIN_API_KEY</span> 解锁收费开关、限额与账号管理。</p>
      <form id="loginForm">
        <div class="field">
          <label for="adminKeyInput">Admin API Key</label>
          <input id="adminKeyInput" type="password" placeholder="输入管理员密钥" autocomplete="current-password" required />
        </div>
        <button class="btn primary" type="submit" style="width:100%;">进入控制台</button>
      </form>
      <p id="loginError" class="muted" style="color:var(--rose);margin-top:10px;"></p>
    </div>

    <!-- Main Dashboard -->
    <div id="dashView" class="hidden">
      <div class="header">
        <div class="brand">
          <div class="brand-dot">S</div>
          <div>
            <h1>Shadolo 远程控制台</h1>
            <div style="display:flex;gap:8px;align-items:center;margin-top:4px;flex-wrap:wrap;">
              <span class="pill">ENV: ${safeEnv}</span>
              <span id="billingModeBadge" class="pill green">免费公测开放中</span>
              <span id="speechModeBadge" class="pill mint">云端语音正常</span>
            </div>
          </div>
        </div>
        <div style="display:flex;gap:8px;">
          <button id="refreshBtn" class="btn soft" type="button">刷新数据</button>
          <button id="logoutBtn" class="btn" type="button">锁定退出</button>
        </div>
      </div>

      <div id="migrationAlert" class="alert hidden">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <strong>提示：当前 Supabase 尚未创建 app_runtime_config / is_disabled 字段，全局开关暂存于进程内存。</strong>
          <button id="copySqlBtn" class="btn sm" type="button">复制迁移 SQL</button>
        </div>
        <details style="margin-top:6px;">
          <summary style="cursor:pointer;font-weight:600;">展开查看 SQL（粘贴到 Supabase SQL Editor 运行一次即可）</summary>
          <pre id="migrationSqlText">${safeSql}</pre>
        </details>
      </div>

      <!-- Overview Stats -->
      <div class="grid-4">
        <div class="card">
          <div class="stat-label">总注册账号</div>
          <div id="statTotalUsers" class="stat-val">0</div>
          <div id="statPlanBreakdown" class="stat-sub">—</div>
        </div>
        <div class="card">
          <div class="stat-label">今日活跃用户</div>
          <div id="statTodayActive" class="stat-val">0</div>
          <div id="statDisabledUsers" class="stat-sub">封禁：0</div>
        </div>
        <div class="card">
          <div class="stat-label">今日云端 TTS 字符</div>
          <div id="statTodayTts" class="stat-val">0</div>
          <div id="statTodayCache" class="stat-sub">缓存命中：0 次</div>
        </div>
        <div class="card">
          <div class="stat-label">今日云端 ASR 分钟</div>
          <div id="statTodayAsr" class="stat-val">0</div>
          <div class="stat-sub">优先走免费 API 通道</div>
        </div>
      </div>

      <!-- Global Switches & Limits -->
      <div class="card section">
        <h2>全局收费开关与云端限额</h2>
        <div class="grid-3" style="margin-bottom:14px;">
          <div class="toggle-box">
            <div>
              <div style="font-weight:700;font-size:13.5px;">开启收费模式</div>
              <div class="muted">关闭 = 全员免费公测（隐藏前端升级/付费墙）；开启 = 立即恢复试用与 Pro 收费</div>
            </div>
            <label class="switch"><input id="cfgBilling" type="checkbox" /><span class="slider"></span></label>
          </div>
          <div class="toggle-box">
            <div>
              <div style="font-weight:700;font-size:13.5px;">云端 TTS / ASR 总开关</div>
              <div class="muted">异常或防刷熔断时关闭，所有扩展将自动平滑回落浏览器免费语音</div>
            </div>
            <label class="switch"><input id="cfgCloudSpeech" type="checkbox" /><span class="slider"></span></label>
          </div>
          <div class="toggle-box">
            <div>
              <div style="font-weight:700;font-size:13.5px;">免费 API 优先</div>
              <div class="muted">TTS 优先 Azure 免费层 / SiliconFlow 并降级高价 HD；ASR 优先 Groq 免费层</div>
            </div>
            <label class="switch"><input id="cfgFreeApiFirst" type="checkbox" /><span class="slider"></span></label>
          </div>
        </div>

        <div class="grid-3" style="margin-bottom:14px;">
          <div class="field" style="margin:0;">
            <label for="cfgFreeTts">免费期单人月度 TTS 字数上限</label>
            <input id="cfgFreeTts" type="number" min="0" step="1000" />
          </div>
          <div class="field" style="margin:0;">
            <label for="cfgFreeAsr">免费期单人月度 ASR 秒数上限（<span id="asrMinHint">120</span> 分钟）</label>
            <input id="cfgFreeAsr" type="number" min="0" step="60" />
          </div>
          <div class="field" style="margin:0;">
            <label for="cfgNotice">远程公告条（留空则不显示）</label>
            <input id="cfgNotice" type="text" maxlength="240" placeholder="例如：公测免费开放中，欢迎反馈" />
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <span id="cfgUpdatedAt" class="muted">最近更新：—</span>
          <button id="saveConfigBtn" class="btn primary" type="button">保存配置并立即生效</button>
        </div>
      </div>

      <!-- User Account Management -->
      <div class="card section">
        <h2>账号远程控制</h2>
        <div class="toolbar">
          <input id="userSearch" class="grow" type="search" placeholder="搜索邮箱、备注或 User ID…" />
          <select id="userPlanFilter" style="width:140px;">
            <option value="all">全部套餐</option>
            <option value="free">Free</option>
            <option value="trial">Trial</option>
            <option value="pro_monthly">Pro Monthly</option>
            <option value="pro_annual">Pro Annual</option>
          </select>
          <select id="userStatusFilter" style="width:120px;">
            <option value="all">全部状态</option>
            <option value="active">正常</option>
            <option value="disabled">已封禁</option>
          </select>
          <button id="searchUsersBtn" class="btn soft" type="button">查询</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>账号邮箱 / 备注</th>
                <th>套餐 / 到期</th>
                <th>周期用量 (TTS / ASR)</th>
                <th>今日用量</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="usersTbody">
              <tr><td colspan="6" class="muted">加载中…</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Redeem Codes -->
      <div class="card section">
        <h2>兑换码管理（开收费后直接可用）</h2>
        <div class="toolbar">
          <input id="codeCustom" style="width:180px;" type="text" placeholder="留空自动生成随机码" />
          <select id="codePlan" style="width:130px;">
            <option value="pro_monthly">月度 Pro</option>
            <option value="pro_annual">年度 Pro</option>
          </select>
          <input id="codeDays" style="width:95px;" type="number" value="30" min="1" title="天数" />
          <input id="codeMaxUses" style="width:95px;" type="number" value="1" min="1" title="最大次数" />
          <input id="codeNote" class="grow" type="text" placeholder="备注（如：小红书内测 / 赠送）" />
          <button id="createCodeBtn" class="btn primary" type="button">生成兑换码</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>兑换码</th>
                <th>套餐 / 天数</th>
                <th>核销进度</th>
                <th>备注</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="codesTbody">
              <tr><td colspan="5" class="muted">加载中…</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>

  <!-- Edit User Modal -->
  <div id="editModal" class="modal-backdrop hidden">
    <div class="card modal">
      <h2>编辑账号：<span id="editUserEmail" class="mono" style="font-size:13px;"></span></h2>
      <form id="editUserForm">
        <input id="editUserId" type="hidden" />
        <div class="grid-2">
          <div class="field">
            <label for="editPlan">套餐</label>
            <select id="editPlan">
              <option value="free">Free</option>
              <option value="trial">Trial</option>
              <option value="pro_monthly">Pro Monthly</option>
              <option value="pro_annual">Pro Annual</option>
            </select>
          </div>
          <div class="field">
            <label for="editGrantDays">额外赠送 Pro 天数（0=不加）</label>
            <input id="editGrantDays" type="number" min="0" value="0" />
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="editTtsLimit">个人 TTS 字数上限</label>
            <input id="editTtsLimit" type="number" min="0" step="1000" />
          </div>
          <div class="field">
            <label for="editAsrLimit">个人 ASR 秒数上限</label>
            <input id="editAsrLimit" type="number" min="0" step="60" />
          </div>
        </div>
        <div class="field">
          <label for="editNote">管理员备注</label>
          <input id="editNote" type="text" maxlength="300" placeholder="例如：内测好友 / 高频用户" />
        </div>
        <div style="display:flex;gap:18px;margin-bottom:14px;font-size:13px;">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="editResetUsage" type="checkbox" style="width:auto;" /> 清零已用额度
          </label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:var(--rose);">
            <input id="editDisabled" type="checkbox" style="width:auto;" /> 封禁此账号
          </label>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button id="closeModalBtn" class="btn" type="button">取消</button>
          <button class="btn primary" type="submit">保存修改</button>
        </div>
      </form>
    </div>
  </div>

  <div id="toast" class="toast hidden"></div>

  <script>
    const KEY_STORAGE = 'shadolo_admin_key_session';
    let adminKey = sessionStorage.getItem(KEY_STORAGE) || '';
    let currentUsers = [];

    const $ = (id) => document.getElementById(id);
    function showToast(msg) {
      const el = $('toast');
      el.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(el._t);
      el._t = setTimeout(() => el.classList.add('hidden'), 2600);
    }

    async function api(path, opts = {}) {
      const resp = await fetch(path, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Key': adminKey,
          ...(opts.headers || {}),
        },
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const err = new Error(data.message || data.error || ('HTTP ' + resp.status));
        err.status = resp.status;
        throw err;
      }
      return data;
    }

    function fmtDate(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '—' : d.toISOString().slice(0, 10);
    }

    function renderOverview(data) {
      const c = data.config;
      $('cfgBilling').checked = Boolean(c.billingEnabled);
      $('cfgCloudSpeech').checked = Boolean(c.cloudSpeechEnabled);
      $('cfgFreeApiFirst').checked = Boolean(c.freeApiFirst);
      $('cfgFreeTts').value = c.freeTtsCharsLimit;
      $('cfgFreeAsr').value = c.freeAsrSecondsLimit;
      $('asrMinHint').textContent = String(Math.round(c.freeAsrSecondsLimit / 60));
      $('cfgNotice').value = c.noticeBanner || '';
      $('cfgUpdatedAt').textContent = '最近更新：' + new Date(c.updatedAt).toLocaleString();

      const billBadge = $('billingModeBadge');
      billBadge.textContent = c.billingEnabled ? '正式收费模式' : '免费公测开放中';
      billBadge.className = 'pill ' + (c.billingEnabled ? 'amber' : 'green');

      const speechBadge = $('speechModeBadge');
      speechBadge.textContent = c.cloudSpeechEnabled ? '云端语音正常' : '云端语音已熔断';
      speechBadge.className = 'pill ' + (c.cloudSpeechEnabled ? 'mint' : 'rose');

      $('migrationAlert').classList.toggle('hidden', Boolean(data.persistedInDb));

      const s = data.stats;
      $('statTotalUsers').textContent = String(s.totalUsers);
      $('statPlanBreakdown').textContent =
        'Free ' + (s.planCounts.free || 0) +
        ' · Trial ' + (s.planCounts.trial || 0) +
        ' · Pro ' + ((s.planCounts.pro_monthly || 0) + (s.planCounts.pro_annual || 0));
      $('statTodayActive').textContent = String(s.todayActiveUsers);
      $('statDisabledUsers').textContent = '已封禁：' + s.disabledUsers;
      $('statTodayTts').textContent = Number(s.todayTtsChars).toLocaleString();
      $('statTodayCache').textContent = 'R2/缓存命中：' + s.todayTtsCacheHits + ' 次';
      $('statTodayAsr').textContent = (Number(s.todayAsrSeconds) / 60).toFixed(1) + ' min';
    }

    function renderUsers(users) {
      currentUsers = users;
      const tbody = $('usersTbody');
      tbody.textContent = '';
      if (!users.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 6;
        td.className = 'muted';
        td.textContent = '暂无匹配账号';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }
      for (const u of users) {
        const tr = document.createElement('tr');
        const p = u.profile;
        const e = u.entitlement;

        const tdEmail = document.createElement('td');
        const emailDiv = document.createElement('div');
        emailDiv.style.fontWeight = '700';
        emailDiv.textContent = p.email;
        const noteDiv = document.createElement('div');
        noteDiv.className = 'muted';
        noteDiv.textContent = p.adminNote ? '备注：' + p.adminNote : p.userId.slice(0, 8);
        tdEmail.append(emailDiv, noteDiv);

        const tdPlan = document.createElement('td');
        const planPill = document.createElement('span');
        planPill.className = 'pill ' + (e.plan.startsWith('pro') ? 'mint' : e.plan === 'trial' ? 'amber' : '');
        planPill.textContent = e.plan;
        const expDiv = document.createElement('div');
        expDiv.className = 'muted mono';
        expDiv.style.marginTop = '3px';
        expDiv.textContent = e.plan.startsWith('pro') ? '止 ' + fmtDate(e.proExpiresAt) : e.plan === 'trial' ? '试 ' + fmtDate(e.trialEndsAt) : '—';
        tdPlan.append(planPill, expDiv);

        const tdQuota = document.createElement('td');
        tdQuota.className = 'mono';
        tdQuota.style.fontSize = '12px';
        tdQuota.textContent = e.ttsCharsUsed.toLocaleString() + '/' + e.ttsCharsLimit.toLocaleString() + ' 字 · ' + Math.round(e.asrSecondsUsed / 60) + '/' + Math.round(e.asrSecondsLimit / 60) + 'm';

        const tdToday = document.createElement('td');
        tdToday.className = 'mono muted';
        tdToday.textContent = u.todayTtsChars + ' 字 · ' + (u.todayAsrSeconds / 60).toFixed(1) + 'm';

        const tdStatus = document.createElement('td');
        const stPill = document.createElement('span');
        stPill.className = 'pill ' + (p.isDisabled ? 'rose' : 'green');
        stPill.textContent = p.isDisabled ? '已封禁' : '正常';
        tdStatus.appendChild(stPill);

        const tdAct = document.createElement('td');
        const box = document.createElement('div');
        box.className = 'actions';

        const btnEdit = document.createElement('button');
        btnEdit.className = 'btn sm soft';
        btnEdit.type = 'button';
        btnEdit.textContent = '编辑';
        btnEdit.onclick = () => openEditModal(u);

        const btnPro = document.createElement('button');
        btnPro.className = 'btn sm';
        btnPro.type = 'button';
        btnPro.textContent = '+30天Pro';
        btnPro.onclick = () => quickPatchUser(p.userId, { grantDays: 30 }, '已赠送 30 天 Pro');

        const btnBan = document.createElement('button');
        btnBan.className = 'btn sm ' + (p.isDisabled ? 'primary' : 'danger');
        btnBan.type = 'button';
        btnBan.textContent = p.isDisabled ? '解封' : '封禁';
        btnBan.onclick = () => quickPatchUser(p.userId, { isDisabled: !p.isDisabled }, p.isDisabled ? '已解封账号' : '已封禁账号');

        box.append(btnEdit, btnPro, btnBan);
        tdAct.appendChild(box);
        tr.append(tdEmail, tdPlan, tdQuota, tdToday, tdStatus, tdAct);
        tbody.appendChild(tr);
      }
    }

    function renderCodes(codes) {
      const tbody = $('codesTbody');
      tbody.textContent = '';
      if (!codes.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 5;
        td.className = 'muted';
        td.textContent = '暂无兑换码';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }
      for (const c of codes) {
        const tr = document.createElement('tr');
        const tdCode = document.createElement('td');
        tdCode.className = 'mono';
        tdCode.style.fontWeight = '700';
        tdCode.textContent = c.code;

        const tdPlan = document.createElement('td');
        tdPlan.textContent = c.plan + ' · ' + c.durationDays + ' 天';

        const tdUse = document.createElement('td');
        tdUse.className = 'mono';
        tdUse.textContent = c.usedCount + ' / ' + c.maxUses;

        const tdNote = document.createElement('td');
        tdNote.className = 'muted';
        tdNote.textContent = c.note || '—';

        const tdAct = document.createElement('td');
        const box = document.createElement('div');
        box.className = 'actions';
        const btnCopy = document.createElement('button');
        btnCopy.className = 'btn sm soft';
        btnCopy.type = 'button';
        btnCopy.textContent = '复制';
        btnCopy.onclick = () => navigator.clipboard.writeText(c.code).then(() => showToast('已复制：' + c.code));
        const btnDel = document.createElement('button');
        btnDel.className = 'btn sm danger';
        btnDel.type = 'button';
        btnDel.textContent = '删除';
        btnDel.onclick = async () => {
          try {
            await api('/admin/api/redeem-codes/' + encodeURIComponent(c.code), { method: 'DELETE' });
            showToast('已删除兑换码');
            await loadCodes();
          } catch (err) { showToast(err.message); }
        };
        box.append(btnCopy, btnDel);
        tdAct.appendChild(box);
        tr.append(tdCode, tdPlan, tdUse, tdNote, tdAct);
        tbody.appendChild(tr);
      }
    }

    function openEditModal(u) {
      $('editUserId').value = u.profile.userId;
      $('editUserEmail').textContent = u.profile.email;
      $('editPlan').value = u.entitlement.plan;
      $('editGrantDays').value = '0';
      $('editTtsLimit').value = String(u.entitlement.ttsCharsLimit);
      $('editAsrLimit').value = String(u.entitlement.asrSecondsLimit);
      $('editNote').value = u.profile.adminNote || '';
      $('editResetUsage').checked = false;
      $('editDisabled').checked = Boolean(u.profile.isDisabled);
      $('editModal').classList.remove('hidden');
    }

    async function quickPatchUser(userId, patch, msg) {
      try {
        await api('/admin/api/users/' + encodeURIComponent(userId), {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        showToast(msg);
        await loadAll();
      } catch (err) {
        showToast(err.message);
      }
    }

    async function loadUsers() {
      const params = new URLSearchParams({
        q: $('userSearch').value.trim(),
        plan: $('userPlanFilter').value,
        status: $('userStatusFilter').value,
      });
      const data = await api('/admin/api/users?' + params.toString());
      renderUsers(data.users || []);
    }

    async function loadCodes() {
      const data = await api('/admin/api/redeem-codes');
      renderCodes(data.codes || []);
    }

    async function loadAll() {
      const [overview, usersData, codesData] = await Promise.all([
        api('/admin/api/overview'),
        api('/admin/api/users?' + new URLSearchParams({
          q: $('userSearch').value.trim(),
          plan: $('userPlanFilter').value,
          status: $('userStatusFilter').value,
        }).toString()),
        api('/admin/api/redeem-codes'),
      ]);
      renderOverview(overview);
      renderUsers(usersData.users || []);
      renderCodes(codesData.codes || []);
    }

    async function enterDashboard() {
      try {
        await loadAll();
        $('loginView').classList.add('hidden');
        $('dashView').classList.remove('hidden');
        $('loginError').textContent = '';
      } catch (err) {
        sessionStorage.removeItem(KEY_STORAGE);
        adminKey = '';
        $('dashView').classList.add('hidden');
        $('loginView').classList.remove('hidden');
        $('loginError').textContent = err.message || '认证失败';
      }
    }

    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      adminKey = $('adminKeyInput').value.trim();
      if (!adminKey) return;
      sessionStorage.setItem(KEY_STORAGE, adminKey);
      await enterDashboard();
    });

    $('logoutBtn').addEventListener('click', () => {
      sessionStorage.removeItem(KEY_STORAGE);
      adminKey = '';
      $('adminKeyInput').value = '';
      $('dashView').classList.add('hidden');
      $('loginView').classList.remove('hidden');
    });

    $('refreshBtn').addEventListener('click', () => loadAll().then(() => showToast('已刷新')).catch((e) => showToast(e.message)));
    $('cfgFreeAsr').addEventListener('input', () => {
      $('asrMinHint').textContent = String(Math.round(Number($('cfgFreeAsr').value || 0) / 60));
    });

    $('saveConfigBtn').addEventListener('click', async () => {
      try {
        const res = await api('/admin/api/config', {
          method: 'PATCH',
          body: JSON.stringify({
            billingEnabled: $('cfgBilling').checked,
            cloudSpeechEnabled: $('cfgCloudSpeech').checked,
            freeApiFirst: $('cfgFreeApiFirst').checked,
            freeTtsCharsLimit: Number($('cfgFreeTts').value || 0),
            freeAsrSecondsLimit: Number($('cfgFreeAsr').value || 0),
            noticeBanner: $('cfgNotice').value.trim(),
          }),
        });
        showToast(res.config.billingEnabled ? '已切换为正式收费模式' : '已保存（当前：免费公测开放）');
        await loadAll();
      } catch (err) {
        showToast(err.message);
      }
    });

    $('searchUsersBtn').addEventListener('click', () => loadUsers().catch((e) => showToast(e.message)));
    $('userPlanFilter').addEventListener('change', () => loadUsers().catch((e) => showToast(e.message)));
    $('userStatusFilter').addEventListener('change', () => loadUsers().catch((e) => showToast(e.message)));
    $('userSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadUsers().catch((err) => showToast(err.message)); });

    $('closeModalBtn').addEventListener('click', () => $('editModal').classList.add('hidden'));
    $('editUserForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = $('editUserId').value;
      try {
        await api('/admin/api/users/' + encodeURIComponent(userId), {
          method: 'PATCH',
          body: JSON.stringify({
            plan: $('editPlan').value,
            grantDays: Number($('editGrantDays').value || 0),
            ttsCharsLimit: Number($('editTtsLimit').value || 0),
            asrSecondsLimit: Number($('editAsrLimit').value || 0),
            adminNote: $('editNote').value.trim(),
            resetUsage: $('editResetUsage').checked,
            isDisabled: $('editDisabled').checked,
          }),
        });
        $('editModal').classList.add('hidden');
        showToast('账号配置已更新');
        await loadAll();
      } catch (err) {
        showToast(err.message);
      }
    });

    $('createCodeBtn').addEventListener('click', async () => {
      try {
        const res = await api('/admin/api/redeem-codes', {
          method: 'POST',
          body: JSON.stringify({
            code: $('codeCustom').value.trim() || undefined,
            plan: $('codePlan').value,
            durationDays: Number($('codeDays').value || 30),
            maxUses: Number($('codeMaxUses').value || 1),
            note: $('codeNote').value.trim(),
          }),
        });
        $('codeCustom').value = '';
        $('codeNote').value = '';
        showToast('已生成兑换码：' + res.code.code);
        await loadCodes();
      } catch (err) {
        showToast(err.message);
      }
    });

    $('copySqlBtn').addEventListener('click', () => {
      navigator.clipboard.writeText($('migrationSqlText').textContent).then(() => showToast('已复制迁移 SQL'));
    });

    if (adminKey) {
      enterDashboard();
    }
  </script>
</body>
</html>`;
}
