/* A slow history download must never prevent account or article lookup. */
const H = {
  page: 'home', query: '', kind: '', offset: 0,
  status: window.KB_SNAPSHOT?.['update_status.json'] || null,
  library: window.KB_SNAPSHOT?.['data/library.json'] || [],
  changes: [], checks: [], comparisons: [], sources: {feeds: []}, quality: {issues: []}
};
const hx=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function official(u){try{const x=new URL(u);return ['https:','http:'].includes(x.protocol)&&['kjs.mof.gov.cn','www.mof.gov.cn','tfs.mof.gov.cn','www.csrc.gov.cn'].includes(x.hostname)?hx(x.href):'#';}catch{return '#';}}
function dateCN(s){if(!s)return '尚无记录';const d=new Date(s);return isNaN(d)?hx(s):d.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'（北京时间）';}
const hubFiles = {
  home: [], library: ['library'], document: ['library'],
  sources: ['sources', 'comparisons', 'quality'], changes: ['checks', 'changes']
};
const fileLabels = {
  library: '官方资料', changes: '版本记录', checks: '检查历史',
  sources: '来源清单', quality: '质量记录', comparisons: '准则对照'
};
function validEvents(data) {
  return Array.isArray(data) && data.every(e => Array.isArray(e?.changes)
    && e.changes.every(d => Array.isArray(d?.before) && Array.isArray(d?.after)));
}
const fileVersions = new Map();
const pendingFiles = new Map();

function validateFile(key, data) {
  const valid = {
    status: () => typeof data?.checked === 'string' && Number.isFinite(Date.parse(data.checked))
      && typeof data.complete === 'boolean' && Array.isArray(data.sources) && Array.isArray(data.errors),
    sources: () => Array.isArray(data?.feeds) && data.feeds.every(f => Array.isArray(f?.urls)),
    quality: () => Array.isArray(data?.issues) && Array.isArray(data?.repairs),
    library: () => Array.isArray(data) && data.every(d => typeof d?.text === 'string' && Array.isArray(d.attachments)
      && d.attachments.every(a => a && typeof a.url === 'string') && typeof d.id === 'string'),
    checks: () => Array.isArray(data) && data.every(d => d?.checked),
    changes: () => validEvents(data),
    comparisons: () => validEvents(data)
  };
  if (!valid[key]()) throw Error('资料格式异常');
  return data;
}

async function readHubFile(key, version) {
  const path = key === 'status' ? 'update_status.json' : 'data/' + key + '.json';
  if (window.KB_SNAPSHOT) return validateFile(key, window.KB_SNAPSHOT[path]);
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const url = version ? path + '?v=' + encodeURIComponent(version) : path;
      const response = await fetch(url, {cache: attempt || !version ? 'no-store' : 'no-cache', signal: controller.signal});
      if (!response.ok) throw Object.assign(Error('HTTP ' + response.status), {status: response.status});
      return validateFile(key, await response.json());
    } catch (e) {
      if (attempt || (e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status))) throw e;
    } finally { clearTimeout(timer); }
    await new Promise(resolve => setTimeout(resolve, 350));
  }
}

// Share in-flight requests, but let the next visit retry a failed download.
function loadHubFile(key, refresh = false) {
  const version = key === 'status' ? '' : H.status?.checked || '';
  if (!refresh && fileVersions.get(key) === version) return Promise.resolve();
  const pending = pendingFiles.get(key);
  if (pending?.version === version) return pending.promise;
  const entry = {version};
  pendingFiles.set(key, entry);
  entry.promise = readHubFile(key, version).then(value => {
    if (pendingFiles.get(key) !== entry) return;
    H[key] = value;
    fileVersions.set(key, version);
  }).catch(error => {
    // A failed manual refresh must not leave an older copy marked as current.
    if (pendingFiles.get(key) === entry && fileVersions.has(key)) fileVersions.set(key, null);
    throw error;
  }).finally(() => {
    if (pendingFiles.get(key) === entry) pendingFiles.delete(key);
  });
  return entry.promise;
}

function statusHTML(unavailable = false) {
  const u = H.status;
  if (u?.offline) return `<div class="hub-status"><b>离线版 · 不自动更新</b><br>打包时库内最近检查时间为 ${dateCN(u.checked)}。查看财政部网站原件需要联网。</div>`;
  const old = u && Date.now() - Date.parse(u.checked) > 36 * 3600000;
  const title = unavailable ? '本次未取得检查状态' : !u ? '正在读取检查记录…'
    : old ? '检查记录已过期' : u.complete ? '本次登记范围检查完成' : '本次检查不完整';
  return `<div class="hub-status"><b>${title}</b>
    ${unavailable ? '<button class="hub-action" data-retry>重试</button>' : ''}
    ${u ? `<br><small>${unavailable ? '上次读取的记录' : '最近检查'}　${dateCN(u.checked)} · 最近完整检查　${dateCN(u.last_success)}</small>` : ''}
    ${u?.recheck?.retried ? `<br><small>本轮补查 ${hx(u.recheck.retried)} 个请求，恢复 ${hx(u.recheck.recovered)} 个。</small>` : ''}
    <br><small>计划每天 09:17 / 21:17（北京时间）检查，实际执行可能延迟。检查范围以来源清单为准。</small></div>`;
}
function closeSide(){document.getElementById('side').classList.remove('open');document.getElementById('scrim').classList.remove('on');document.body.style.overflow='';}
async function hub(page = 'home', id, scroll = 0, refresh = false) {
  const request = S.hub = {page, id};
  S.q = '';
  _q.value = '';
  syncSearchUI();
  closeSug();
  H.page = page;
  closeSide();
  if (_obs) _obs.disconnect();
  S.focus = null;
  document.getElementById('metabar').classList.remove('on');
  document.getElementById('crumb').classList.remove('on');
  const c = document.getElementById('content');
  c.innerHTML = '<div class="hub" id="hubview"></div>';
  c.scrollTop = 0;
  const v = document.getElementById('hubview');
  if (page === 'home') {
    home(v);
    c.scrollTop = scroll;
    let unavailable = false;
    try { await loadHubFile('status', true); } catch { unavailable = true; }
    if (S.hub === request) v.querySelector('.hub-status').outerHTML = statusHTML(unavailable);
    return;
  }
  v.innerHTML = '<p role="status">正在读取资料…</p>';
  let statusError = false;
  if (page === 'changes') {
    try { await loadHubFile('status', true); } catch { statusError = true; }
    if (S.hub !== request) return;
  }
  const keys = hubFiles[page];
  const results = await Promise.allSettled(keys.map(k => loadHubFile(k, refresh)));
  if (S.hub !== request) return;
  const failed = keys.filter((k, i) => results[i].status === 'rejected');
  const missing = key => failed.includes(key) && !fileVersions.has(key);
  if ((page === 'library' || page === 'document') && missing('library')) v.innerHTML = '<h1>官方资料库</h1>';
  else if (page === 'library') library(v);
  else if (page === 'document') docView(v, id, request);
  else if (page === 'sources') sources(v, missing);
  else if (page === 'changes') changes(v, missing, statusError);
  if (failed.length) {
    const details = failed.map(k => fileLabels[k] + (missing(k) ? '暂时无法读取' : '暂用上次读取的内容'));
    v.insertAdjacentHTML('afterbegin', `<div class="hub-note" role="status">${details.join('，')}。
      <button class="hub-action" data-retry>重新加载</button></div>`);
  }
  c.scrollTop = scroll;
}
document.getElementById('content').addEventListener('click', event => {
  if (!event.target.closest('[data-retry]') || !S.hub) return;
  hub(S.hub.page, S.hub.id, snapScroll());
});
function home(v){
  v.innerHTML = `<section class="pg pg-home">
    <div class="pg-overline">企业会计准则知识库　/　工作台${H.status?.offline ? '　·　离线版' : ''}</div>
    <h1>这笔业务，用哪个科目？</h1>
    <p class="lead">在顶部搜索业务、科目或编号，查借贷方向、分录示例和财政部原文。</p>
    ${Guide.shortcuts()}
    <div class="pg-tiles">
      <button data-directory><span><b>科目速查</b><small>${STAT.sb} 个科目及相关项目 · 可并排对比</small></span>→</button>
      <button data-case="0"><span><b>客户先付货款，还没发货</b><small>合同负债、预收账款与增值税</small></span>→</button>
      <button data-case="11"><span><b>设备维修费计入哪里</b><small>按受益对象区分生产、行政与销售</small></span>→</button>
      <button data-case="27"><span><b>出售设备和报废设备</b><small>区分资产处置损益与营业外支出</small></span>→</button>
    </div>
  </section>
  <div class="metrics"><span><b>${PRACTICE.cases.length}</b>业务场景</span>
    <span><b>${DATA.length}</b>条文与问答等</span><span><b>${STAT.library ?? (H.library.length || "—")}</b>官方文档</span>
    <span><b>${STAT.changes ?? (H.changes.length || "—")}</b>版本记录</span></div>
  <div class="hub-grid">
    <article class="hub-card"><h2>准则与解释</h2><p>按准则目录阅读条文，核对文号、版本与适用时间。</p>
      <button class="hub-action" data-search="收入">查收入相关条文 →</button></article>
    <article class="hub-card"><h2>官方资料库</h2><p>检索已采集的正文和附件，包括实施问答、政策解读与监管资料。</p>
      <button class="hub-action" data-hub="library">进入资料库 →</button></article>
    <article class="hub-card"><h2>知识体系与权威来源</h2><p>了解准则、实施指导和监管资料之间的关系。</p>
      <button class="hub-action" data-hub="sources">查看知识体系 →</button></article>
    <article class="hub-card"><h2>更新记录</h2><p>查阅新增文件、版本差异与采集异常。</p>
      <button class="hub-action" data-hub="changes">查看更新记录 →</button></article>
  </div>${statusHTML()}
  <p class="lead">科目用法和分录由本库整理。自动采集仅更新官方资料库，历史条文的效力与适用范围请核对原文。</p>`;
}
function library(v){const kinds=[...new Set(H.library.map(x=>x.kind))].sort();v.innerHTML=`<span class="eyebrow">OFFICIAL LIBRARY</span><h1>官方资料库</h1><p class="lead">搜索已采集正文与附件文本。资料按来源持续更新，草案单独标记；原有条文级查询仍在左侧目录。</p><div class="hub-filters"><input id="libq" aria-label="搜索官方资料" placeholder="标题、正文、附件关键词" value="${hx(H.query)}"><select id="libkind" aria-label="资料类型"><option value="">全部类型</option>${kinds.map(k=>`<option ${H.kind===k?'selected':''}>${hx(k)}</option>`).join('')}</select></div><div id="libresults"></div>`;const render=()=>{const q=H.query.trim().toLowerCase();const rows=H.library.filter(x=>(!H.kind||x.kind===H.kind)&&(!q||[x.title,x.text,...x.attachments.map(a=>a.text||'')].join(' ').toLowerCase().includes(q)));document.getElementById('libresults').innerHTML=`<p><small>${rows.length} 份资料 · 正文自动采集，法律效力需核对</small></p><div class="hub-list">${rows.slice(H.offset,H.offset+20).map(x=>`<article class="hub-card"><span class="tag">${hx(x.kind)}</span><span class="tag">${hx(x.publisher)}</span><br><button data-doc="${x.id}">${hx(x.title)}</button><p>${hx(x.text.slice(0,150))}…</p><small>最近内容入库 ${dateCN(x.updated_at)}</small></article>`).join('')||'<p>没有匹配的资料。</p>'}</div><div class="pager"><button id="libprev" ${H.offset===0?'disabled':''}>上一页</button><span>${rows.length?Math.floor(H.offset/20)+1:0} / ${Math.ceil(rows.length/20)}</span><button id="libnext" ${H.offset+20>=rows.length?'disabled':''}>下一页</button></div>`;document.getElementById('libprev').onclick=()=>{H.offset-=20;render();};document.getElementById('libnext').onclick=()=>{H.offset+=20;render();};};document.getElementById('libq').oninput=e=>{H.query=e.target.value;H.offset=0;render();};document.getElementById('libkind').onchange=e=>{H.kind=e.target.value;H.offset=0;render();};render();}
function docView(v,id,request){const d=H.library.find(x=>x.id===id);if(!d){v.textContent='未找到资料';return;}v.innerHTML=`<button class="hub-action" data-hub="library">← 返回资料库</button><h1>${hx(d.title)}</h1><span class="tag">${hx(d.kind)}</span><span class="tag">${hx(d.publisher)}</span><div class="hub-note">${hx(d.status)}<br>采集版本：${dateCN(d.updated_at)} · <a href="${official(d.url)}" target="_blank" rel="noopener">核对官方原文 ↗</a></div><pre>${hx(d.text)}</pre>${d.attachments.map(a=>`<details><summary>附件：${hx(a.title)} · ${a.status==='extracted'?'已提取文本':'全文待处理'}</summary><a href="${official(a.url)}" target="_blank" rel="noopener">官方附件 ↗</a><pre>${hx(a.text||a.error)}</pre></details>`).join('')}<h2>该资料的版本记录</h2><div id="doc-history">正在读取版本记录…</div>`;
  loadDocumentHistory(v.querySelector('#doc-history'), request);
}

async function loadDocumentHistory(node, request) {
  let notice = '';
  try { await loadHubFile('changes'); }
  catch {
    const note = fileVersions.has('changes') ? '暂用上次的版本记录。' : '版本记录暂不可用。';
    notice = `<div role="status" class="hub-note">${note}<button class="hub-action" data-retry>重新加载</button></div>`;
  }
  if (request !== S.hub || !node.isConnected) return;
  node.innerHTML = notice + eventList(H.changes.filter(x => x.document_id === request.id));
}
const paths=[['准则依据','基本准则 → 具体准则 → 准则解释','明确确认、计量和列报要求。先核对企业类型、报告期间及过渡安排。','https://kjs.mof.gov.cn/zt/kjzzss/kuaijizhunzeshishi/'],['实施指导','应用指南 → 实施问答 → 应用案例','用指南理解条文，用问答定位边界，用案例检验事实条件。案例不能脱离前提直接套用。','https://kjs.mof.gov.cn/zt/kjzzss/sswd/'],['政策与年报','政策解读 → 年报通知 → 实施情况分析报告','了解修订背景、年报重点与常见执行问题。年度报告属于分析资料。','https://kjs.mof.gov.cn/zhengcejiedu/'],['资本市场监管','会计类监管指引 → 年度会计监管报告','帮助上市公司及相关主体理解监管关注事项，需核对适用对象，不能一概扩大到所有企业。','https://www.csrc.gov.cn/csrc/c100038/c7572064/content.shtml'],['前沿跟踪','征求意见稿 → 正式发布 → 生效与衔接','草案仅用于跟踪和学习；自动发现不等于已生效，不覆盖现行条文。','https://kjs.mof.gov.cn/gongzuotongzhi/']];
function sources(v,missing){v.innerHTML=`<span class="eyebrow">KNOWLEDGE MAP</span><h1>知识体系与权威来源</h1><p class="lead">推荐学习顺序：业务事实 → 适用准则 → 配套解释与指南 → 问答和案例 → 披露与监管要求。</p><div class="hub-grid">${paths.map(([t,p,n,u])=>`<article class="hub-card"><h2>${t}</h2><b>${p}</b><p>${n}</p><a href="${official(u)}" target="_blank" rel="noopener">官方入口 ↗</a></article>`).join('')}</div><div class="hub-note">部分应用指南以正式出版物发行，本库仅链接或采集公开官方网页，不将网络流传扫描件当作已核验官方全文。政府会计、小企业会计、税法及国际准则有各自适用体系，不与企业会计准则混用。</div><h2>自动检查范围</h2><p>财政部登记栏目按配置遍历；已采集文档持续复查。证监会复查登记文档并扫描官网首页重点链接，不能覆盖全站或全部栏目。</p>${missing('sources') ? '来源清单暂不可用' : H.sources.feeds.map(x=>`<p><a href="${official(x.urls[0])}" target="_blank" rel="noopener">${hx(x.name)}</a> · 遍历层数 ${x.depth}</p>`).join('')}<h2>新旧准则对照</h2><div class="hub-note"><b>第30号修订重点</b>：财政部政策解读列出利润表五分类及合计项目、管理层业绩指标披露、信息汇总与分解、重要性定义四个方面；修订不涉及确认和计量要求。实施时间按企业范围分批确定。<br><a href="https://kjs.mof.gov.cn/zhengcejiedu/202608/t20260805_3994932.htm" target="_blank" rel="noopener">财政部政策解读 ↗</a> · <a href="https://kjs.mof.gov.cn/zhengcefabu/202608/t20260805_3994927.htm" target="_blank" rel="noopener">正式通知与衔接要求 ↗</a></div>${missing('comparisons') ? '对照暂不可用' : eventList(H.comparisons)}<h2>历史数据质量</h2><p>${missing('quality') ? '质量记录暂不可用' : '已按官方附件修复 ' + H.quality.repairs.length + ' 条提取异常。'}</p>${H.quality.issues.map(x=>`<p>${hx(x.document)}：${hx(x.issue)} · <a href="${official(x.url)}" target="_blank" rel="noopener">核对来源</a></p>`).join('')}`;}
function eventList(events){return events.map(e=>`<details class="hub-card"><summary><span class="tag">${e.type==='added'?'首次采集':e.type==='comparison'?'新旧版本对照':'采集文本变化'}</span>${hx(e.title)}<br><small>${dateCN(e.at)}</small></summary><p>${hx(e.analysis)}</p>${e.type==='added'?'<p>首次建立来源基线，并不表示官方刚刚发布。</p>':''}${e.changes.map(d=>`${d.before.length?`<div class="diff-before">删除 / 原文<br>${hx(d.before.join('\n'))}</div>`:''}${d.after.length?`<div class="diff-after">新增 / 现文<br>${hx(d.after.join('\n'))}</div>`:''}`).join('')||'<p>标题、附件或其他元数据发生变化。</p>'}<a href="${official(e.url)}" target="_blank" rel="noopener">官方来源 ↗</a>${e.document_id?' · <button data-doc="'+e.document_id+'">查看当前正文</button>':''}</details>`).join('');}
function changes(v,missing,statusError){const u=H.status;v.innerHTML=`<span class="eyebrow">CHANGELOG & DIFF</span><h1>更新记录</h1>${statusHTML(statusError)}<p class="lead">下面记录实际入库内容的变化。“首次采集”表示本库新收录；“采集文本变化”表示与上次入库有差异，可能来自官网修改或解析器修复。自动比较不等于政策影响结论。</p><p><a href="https://github.com/pymask/cas-kb/actions/workflows/update-check.yml" target="_blank" rel="noopener">查看任务 / 在 GitHub 手动运行 ↗</a> · <button id="statusrefresh">刷新检查记录</button></p><details><summary>来源检查明细 · ${u ? u.errors.length+' 项异常' : '状态暂不可用'}</summary>${(u?.errors||[]).map(x=>`<p>${hx(x.url)}<br>${hx(x.error)}</p>`).join('')||(u ? '<p>本次记录无错误明细，请同时核对检查范围。</p>' : '')}${(u?.sources||[]).map(x=>`<p>${x.ok?'✓':'!'} ${hx(x.url)}</p>`).join('')}</details><details><summary>历次定期自查（${missing('checks') ? '暂不可用' : '最近 '+H.checks.length+' 次'}）</summary>${H.checks.map(x=>`<p>${dateCN(x.checked)} · ${x.complete?"登记范围完成":"不完整"} · 新增 ${x.counts?.added||0} / 修改 ${x.counts?.changed||0} / 异常 ${x.errors?.length||0}</p>`).join('')}</details><h2>内容版本日志（${missing('changes') ? '暂不可用' : H.changes.length}）</h2><div id="events"></div><button id="moreevents" class="hub-action">显示更多</button>`;let count=0;const more=()=>{document.getElementById('events').insertAdjacentHTML('beforeend',eventList(H.changes.slice(count,count+10)));count+=10;document.getElementById('moreevents').hidden=count>=H.changes.length;};more();document.getElementById('moreevents').onclick=more;document.getElementById('statusrefresh').hidden=!!u?.offline;document.getElementById('statusrefresh').onclick=()=>hub('changes',undefined,0,true);}
document.addEventListener('click',e=>{const a=e.target.closest('[data-hub],[data-doc],[data-search]');if(!a)return;if(a.dataset.hub)hub(a.dataset.hub);else if(a.dataset.doc)hub('document',a.dataset.doc);else searchFor(a.dataset.search);});
const hn=document.createElement('div');hn.id='hubnav';hn.innerHTML='<button data-hub="home">工作台</button><button data-hub="library">官方资料</button><button data-hub="sources">知识体系</button><button data-hub="changes">更新日志</button>';document.getElementById('modes').before(hn);
document.getElementById('checkupd').onclick=()=>hub('changes');
hub();

const originalSearch = doSearch;
doSearch = async function(silent) {
  originalSearch(silent);
  const q = S.q.trim();
  if (!q) return;
  const c = document.getElementById('content');
  const anchor = c.firstElementChild;
  const banner = document.createElement('div');
  banner.className = 'hub-note';
  try {
    await loadHubFile('library');
    const count = H.library.filter(x => [x.title, x.text, ...x.attachments.map(a => a.text || '')].join(' ').includes(q)).length;
    if (!count) return;
    banner.textContent = '官方资料库另有 ' + count + ' 份相关文档（含新采集正文与附件）。 ';
  } catch {
    banner.textContent = '暂时无法检索官方资料库。科目和条文查询仍可使用。 ';
  }
  if (!anchor?.isConnected || S.q !== q) return;
  const b = document.createElement('button');
  b.className = 'hub-action';
  b.textContent = '查看官方资料';
  b.onclick = () => { H.query = q; H.kind = ''; H.offset = 0; hub('library'); };
  banner.append(b);
  if (anchor.matches('.pg-results')) anchor.after(banner);
  else c.prepend(banner);
};
