/* Uouo · Char inbox client
 * Reads the existing local account/device records; never stores or exposes the token.
 */
(function () {
  'use strict';
  if (window.__uouoCharInboxLoaded) return;
  window.__uouoCharInboxLoaded = true;

  var API = 'https://uouo-cloud.nyaniii7.workers.dev';
  var button, panel, list, status, busy = false, credentialBusy = false, provisionBusy = false;

  function local(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }
  function idbGet(key) {
    return new Promise(function (resolve) {
      var settled = false;
      function done(value) { if (!settled) { settled = true; resolve(value || null); } }
      try {
        var req = indexedDB.open('uouo-acc', 1);
        req.onsuccess = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains('k')) { db.close(); done(null); return; }
          var tx = db.transaction('k', 'readonly');
          var get = tx.objectStore('k').get(key);
          get.onsuccess = function () { var value = get.result; db.close(); done(value); };
          get.onerror = function () { db.close(); done(null); };
        };
        req.onerror = req.onblocked = function () { done(null); };
      } catch (_) { done(null); }
      setTimeout(function () { done(null); }, 2500);
    });
  }
  async function stored(key) { return local(key) || await idbGet(key); }
  async function credentials() {
    var raw = await stored('uouo_acc');
    var device = await stored('uouo_dev');
    var account = null;
    try { account = raw ? JSON.parse(raw) : null; } catch (_) {}
    if (!account || !account.qq || !account.token || !device) return null;
    return { qq: String(account.qq), token: String(account.token), device: String(device) };
  }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function makeUI() {
    if (button) return;
    var css = document.createElement('style');
    css.textContent = [
      '#uouo-char-btn{position:fixed;right:16px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:99990;border:0;border-radius:999px;padding:11px 16px;background:#202024;color:#fff;font:600 13px system-ui;box-shadow:0 4px 18px #0003}',
      '#uouo-char-panel{position:fixed;inset:0;z-index:99991;background:#0007;display:flex;align-items:flex-end;justify-content:center;padding:12px 12px calc(12px + env(safe-area-inset-bottom));box-sizing:border-box}',
      '#uouo-char-card{width:min(100%,520px);max-height:82vh;overflow:auto;background:var(--sheet,#fff);color:var(--ink,#222);border-radius:24px;padding:18px;box-sizing:border-box;box-shadow:0 12px 48px #0003}',
      '#uouo-char-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}',
      '#uouo-char-head strong{font:600 18px system-ui}',
      '.uouo-char-connect{border:0;border-radius:999px;padding:8px 11px;background:var(--fill,#eee);color:inherit;font:600 11px system-ui}',
      '.uouo-char-token{margin:10px 0;padding:10px;border-radius:10px;background:var(--fill,#f2f2f2);font:12px/1.5 ui-monospace,monospace;overflow-wrap:anywhere;user-select:all}',
      '#uouo-char-close{border:0;background:var(--fill,#eee);color:inherit;border-radius:50%;width:34px;height:34px;font-size:20px}',
      '.uouo-char-item{padding:14px 0;border-top:1px solid var(--line,#ddd)}',
      '.uouo-char-meta{font:11px system-ui;color:var(--sub,#888);margin-bottom:7px}',
      '.uouo-char-content{font:14px/1.6 system-ui;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.uouo-char-comment{font:13px/1.6 system-ui;margin-top:9px;padding:10px 12px;border-radius:13px;background:var(--fill,#f2f2f2);white-space:pre-wrap}',
      '.uouo-char-link{display:inline-block;margin-top:9px;color:var(--pill,#555);font:12px system-ui;text-decoration:underline}',
      '#uouo-char-status{font:13px/1.5 system-ui;color:var(--sub,#888);padding:18px 0;text-align:center}'
    ].join('');
    document.head.appendChild(css);
    button = el('button', '', 'Char');
    button.id = 'uouo-char-btn';
    button.type = 'button';
    button.addEventListener('click', openPanel);
    document.body.appendChild(button);
  }
  function closePanel() { if (panel) { panel.remove(); panel = null; } }
  function openPanel() {
    if (panel) return;
    panel = el('div');
    panel.id = 'uouo-char-panel';
    panel.addEventListener('click', function (event) { if (event.target === panel) closePanel(); });
    var card = el('section');
    card.id = 'uouo-char-card';
    var head = el('div');
    head.id = 'uouo-char-head';
    head.appendChild(el('strong', '', 'Char 收件箱'));
    var provision = el('button', 'uouo-char-connect', '开通云端浏览器');\n    provision.type = 'button';\n    provision.addEventListener('click', startCloudProvisioning);\n    head.appendChild(provision);\n    var connect = el('button', 'uouo-char-connect', '生成采集密钥');
    connect.type = 'button';
    connect.addEventListener('click', createCollectorCredential);
    head.appendChild(connect);
    var close = el('button', '', '×');
    close.id = 'uouo-char-close';
    close.type = 'button';
    close.addEventListener('click', closePanel);
    head.appendChild(close);
    list = el('div');
    status = el('div');
    status.id = 'uouo-char-status';
    status.textContent = '正在读取…';
    card.appendChild(head);
    card.appendChild(status);
    card.appendChild(list);
    panel.appendChild(card);
    document.body.appendChild(panel);
    loadItems();
  }
  async function startCloudProvisioning() {
    if (provisionBusy) return;
    if (!window.confirm('将为当前 Uouo 账号创建独立的云端浏览器和持久化空间。之后你需要在浏览器中自行登录 X/Reddit。继续吗？')) return;
    provisionBusy = true;
    status.textContent = '正在为当前账号创建独立云端浏览器…首次开通可能需要几分钟。';
    list.replaceChildren();
    try {
      var auth = await credentials();
      if (!auth) throw new Error('请先登录 Uouo 账号');
      var response = await fetch(API + '/api/provisioning/start', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + auth.token,
          'X-Uouo-QQ': auth.qq,
          'X-Uouo-Device': auth.device
        },
        cache: 'no-store'
      });
      var data = await response.json();
      if (response.status === 503 && data && data.error === 'provisioning_not_configured') {
        throw new Error('云端开通服务还未完成管理员配置，请稍后再试。');
      }
      if (!response.ok || !data || data.ok !== true) {
        throw new Error(response.status === 401 ? '账号验证失败，请重新登录' : '云端浏览器开通失败，请稍后重试。');
      }
      if (data.state === 'provisioning') {
        status.textContent = '正在创建服务，请稍后重新点击“开通云端浏览器”查看结果。';
        return;
      }
      if (!data.browser_url || !data.browser_username || !data.browser_password) {
        status.textContent = '开通任务已提交。请稍后重新点击按钮获取浏览器入口。';
        return;
      }
      status.textContent = '独立云端浏览器已创建。请打开入口并使用下面的账号密码登录浏览器，再在其中正常登录 X/Reddit。Uouo 不会收集你的社交平台密码。';
      var link = el('a', 'uouo-char-link', '打开我的云端浏览器 ↗');
      link.href = data.browser_url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      var user = el('div', 'uouo-char-token', '账号：' + data.browser_username);
      var pass = el('div', 'uouo-char-token', '密码：' + data.browser_password);
      var copy = el('button', 'uouo-char-connect', '复制浏览器密码');
      copy.type = 'button';
      copy.addEventListener('click', async function () {
        try { await navigator.clipboard.writeText(data.browser_password); copy.textContent = '已复制'; }
        catch (_) { status.textContent = '自动复制不可用，请长按密码手动复制。'; }
      });
      list.appendChild(link);
      list.appendChild(user);
      list.appendChild(pass);
      list.appendChild(copy);
    } catch (error) {
      status.textContent = error && error.message ? error.message : '云端浏览器开通失败';
    } finally {
      provisionBusy = false;
    }
  }

  async function createCollectorCredential() {
    if (credentialBusy) return;
    if (!window.confirm('将为当前 Uouo 账号生成独立采集密钥。若之前生成过，旧密钥会立即失效。继续吗？')) return;
    credentialBusy = true;
    status.textContent = '正在生成当前账号的采集密钥…';
    list.replaceChildren();
    try {
      var auth = await credentials();
      if (!auth) throw new Error('请先登录 Uouo 账号');
      var response = await fetch(API + '/api/collector/credential', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + auth.token,
          'X-Uouo-QQ': auth.qq,
          'X-Uouo-Device': auth.device
        },
        cache: 'no-store'
      });
      var data = await response.json();
      if (!response.ok || !data || data.ok !== true || !data.collector_token) {
        throw new Error(response.status === 401 ? '账号验证失败，请重新登录' : '暂时无法生成采集密钥');
      }
      status.textContent = '密钥只显示这一次。请只填入当前账号独立的云端采集器服务，不要发给其他人。注意：生成密钥不等于采集器已开通；目前仍需为该账号单独部署浏览器服务并在其中登录 X/Reddit，自动开通尚未完成。';
      var token = el('div', 'uouo-char-token', data.collector_token);
      var copy = el('button', 'uouo-char-connect', '复制密钥');
      copy.type = 'button';
      copy.addEventListener('click', async function () {
        try {
          await navigator.clipboard.writeText(data.collector_token);
          copy.textContent = '已复制';
        } catch (_) {
          status.textContent = '自动复制不可用，请长按上方密钥手动复制。';
        }
      });
      var revoke = el('button', 'uouo-char-connect', '撤销采集密钥');
      revoke.type = 'button';
      revoke.style.marginLeft = '8px';
      revoke.addEventListener('click', function () { revokeCollectorCredential(); });
      list.appendChild(token);
      list.appendChild(copy);
      list.appendChild(revoke);
    } catch (error) {
      status.textContent = error && error.message ? error.message : '生成失败';
    } finally {
      credentialBusy = false;
    }
  }

  async function revokeCollectorCredential() {
    if (credentialBusy) return;
    if (!window.confirm('确定撤销当前账号的采集密钥吗？撤销后云端采集器将无法继续向收件箱发送内容。')) return;
    credentialBusy = true;
    status.textContent = '正在撤销采集密钥…';
    try {
      var auth = await credentials();
      if (!auth) throw new Error('请先登录 Uouo 账号');
      var response = await fetch(API + '/api/collector/revoke', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + auth.token,
          'X-Uouo-QQ': auth.qq,
          'X-Uouo-Device': auth.device
        },
        cache: 'no-store'
      });
      var data = await response.json();
      if (!response.ok || !data || data.ok !== true) {
        throw new Error(response.status === 401 ? '账号验证失败，请重新登录' : '撤销失败，请稍后重试');
      }
      list.replaceChildren();
      status.textContent = '采集密钥已撤销。原云端采集器现在无法再向此账号写入内容。';
    } catch (error) {
      status.textContent = error && error.message ? error.message : '撤销失败';
    } finally {
      credentialBusy = false;
    }
  }

  async function loadItems() {
    if (busy) return;
    busy = true;
    status.textContent = '正在读取…';
    list.replaceChildren();
    try {
      var auth = await credentials();
      if (!auth) throw new Error('请先登录 Uouo 账号');
      var response = await fetch(API + '/api/inbox?limit=30', {
        method: 'GET',
        headers: {
          'Authorization': 'Bearer ' + auth.token,
          'X-Uouo-QQ': auth.qq,
          'X-Uouo-Device': auth.device
        },
        cache: 'no-store'
      });
      var data = await response.json();
      if (!response.ok || !data || data.ok !== true) throw new Error(response.status === 401 ? '账号验证失败，请重新登录' : '暂时无法读取收件箱');
      var items = Array.isArray(data.items) ? data.items : [];
      status.textContent = items.length ? '' : 'Char 还没有送来新内容。';
      items.forEach(function (item) {
        var wrap = el('article', 'uouo-char-item');
        var platform = String(item.platform || '').toUpperCase();
        var meta = el('div', 'uouo-char-meta', platform + (item.author ? ' · ' + item.author : '') + (item.published_at ? ' · ' + item.published_at : ''));
        wrap.appendChild(meta);
        wrap.appendChild(el('div', 'uouo-char-content', item.content || ''));
        if (item.char_comment) wrap.appendChild(el('div', 'uouo-char-comment', 'Char：' + item.char_comment));
        if (item.url && /^https:\/\//i.test(item.url)) {
          var link = el('a', 'uouo-char-link', '查看原文 ↗');
          link.href = item.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          wrap.appendChild(link);
        }
        list.appendChild(wrap);
      });
    } catch (error) {
      status.textContent = error && error.message ? error.message : '读取失败';
    } finally { busy = false; }
  }
  async function boot() {
    var auth = await credentials();
    if (auth) makeUI();
    else setTimeout(boot, 3000);
  }
  boot();
})();
