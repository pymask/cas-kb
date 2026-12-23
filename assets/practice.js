/* Reviewed notes, journal examples and verbatim excerpts have separate sources. */
const Guide = (() => {
  const {accounts, cases, evidence} = PRACTICE;
  const subjects = SUBTREE.flatMap(g => g.items);
  const byName = new Map(subjects.map(s => [s.name, s]));
  const byCode = new Map(subjects.filter(s => s.code).map(s => [s.code, s]));
  const normalize = value => value.normalize('NFKC').toLowerCase()
    .replace(/[\s\p{P}]/gu, '').replace(/怎么做分录|怎么入账|如何入账|怎么记账|计入什么科目|用哪个科目|的|了/g, '');
  const names = new Map(subjects.map(s => [normalize(s.name), s.name]));
  const generalTerms = new Set(['押金','报销','维修','质保','折旧','补助','租赁','减值','坏账','佣金']);
  const keys = cases.map(c => [c.title, ...c.keywords].map(normalize));
  const titles = new Map(keys.map(([title], id) => [title, id]));
  const aliases = new Map(subjects.map(s => [s.name, accounts[s.name].aliases.map(normalize)]));

  function find(query) {
    const q = normalize(query);
    if (!q) return {subj: [], scenarios: []};
    const scores = new Map();
    const code = q.match(/^(?:会计)?(?:科目|编码|编号|科目编码|科目编号)?(\d{4})(?!\d)/)?.[1];
    if (byCode.has(code)) {
      const matches = [byCode.get(code)];
      // 解释第3号的编号与原目录重复，两个入口均保留。
      if (code === '4301') matches.push(byName.get('专项储备'));
      return {subj: matches.map(s => ({...s, sc: 300})), scenarios: []};
    }
    function add(name, score) {
      if (score > (scores.get(name) || 0)) scores.set(name, score);
    }
    for (const [key, name] of names) {
      if (q === key) add(name, 300);
      else if (q.length >= 2 && key.includes(q)) add(name, 150);
      else if (q.includes(key)) add(name, 190 + key.length);
      else if (/^\d{3}$/.test(q) && byName.get(name).code.startsWith(q)) add(name, 120);
      for (const a of aliases.get(name)) {
        if (q === a) add(name, 210);
        else if (q.includes(a)) add(name, 135 + a.length);
        else if (q.length >= 2 && a.includes(q)) add(name, 70);
      }
    }
    // A long phrase can contain the opposite side's keywords (客户预付货款 vs 预付货款).
    let intent = q;
    if (/押金|保证金/.test(q) && !/银行|信用证|资本保证金/.test(q)) {
      if (/收回|收到.*退[回还来]|退还给我|退回给我|房东退|对方退/.test(q)) intent = '支付押金';
      else if (/退给|退还给|退回给|退客户|退还客户|退回客户|给客户退|收取|收到|收押金|收保证金|收客户/.test(q)) intent = '收到押金';
      else if (/支付|交给|缴纳|付给|付.*押金|交.*押金|付.*保证金/.test(q)) intent = '支付押金';
      else intent = '押金';
    } else if (/(?:预收|提前收|收到.*预付|客户.*预付).*(?:房租|租金)/.test(q)) {
      intent = '预收租金';
    } else if (/(?:收到|收取).*(?:本月|当月|本期|当期).*(?:房租|租金)/.test(q)) {
      intent = '收到当期租金';
    } else if (/(?:收到|收取).*(?:房租|租金)/.test(q)) {
      intent = '收到租金';
    } else if (/客户.*(?:预付|先付|先打款)|收到.*(?:预付款|预收款)|先收.*(?:发货|交付)/.test(q)) {
      intent = '预收货款';
    } else if (/(?:采购|购买|购进|买入|购入|进货).*(?:运费|运输费|物流费)/.test(q)) {
      intent = '采购运费';
    } else if (/(?:销售|发货|卖货|销货).*(?:运费|运输费|物流费)/.test(q)) {
      intent = '销售运费';
    }
    if (titles.has(q)) intent = q;
    const ranked = [];
    keys.forEach((terms, id) => {
      let score = 0;
      for (const t of terms) {
        if (intent === t) score = 100;
        else if (intent.includes(t)) score = Math.max(score, 45 + t.length);
        else if (generalTerms.has(intent) && t.includes(intent)) score = Math.max(score, 20);
      }
      if (score) ranked.push({id, score});
    });
    ranked.sort((a, b) => b.score - a.score);
    const best = ranked[0]?.score || 0;
    const scenarios = titles.has(q) ? [titles.get(q)] : ranked.filter(r => r.score === best).map(r => r.id);
    if (intent !== q && scenarios.length && !names.has(q)) scores.clear();
    for (const id of scenarios) {
      cases[id].accounts.forEach((name, index) => add(name, (best > 20 || intent === '押金' ? 225 : 90) - index * 5));
    }
    const subj = [...scores].sort((a, b) => b[1] - a[1])
      .map(([name, sc]) => ({...byName.get(name), sc}));
    return {subj, scenarios};
  }

  function citation(key) {
    const ref = evidence[key];
    if (ref.article == null) return ref;
    const r = DATA[ref.article];
    const location = r.k === '准则解释' ? '第' + r.no.split('、')[0] + '项' : r.no;
    return {...ref, title: r.d, number: r.w, location};
  }

  function quoteHTML(key, expanded) {
    const r = citation(key);
    const label = [r.title, r.number, r.location].filter(Boolean).join(' · ');
    return `<details class="pg-quote" ${expanded ? 'open' : ''}>
      <summary>${esc(label)}</summary>
      ${r.review ? `<p class="pg-notice">${esc(r.review)}</p>` : ''}
      <blockquote>${esc(r.quote)}</blockquote>
      <div class="pg-actions"><a href="${escAttr(r.url)}" target="_blank" rel="noopener">财政部原文 ↗</a>
        ${r.article == null ? '' : `<button data-article="${r.article}">库内读全文</button>`}
        <button data-quote="${escAttr(key)}">复制引文</button>
      </div></details>`;
  }

  function quoteText(key) {
    const r = citation(key);
    return [`财政部《${r.title}》`, r.number, r.location, r.review].filter(Boolean).join(' · ') +
      '\n“' + r.quote + '”\n' + r.url;
  }

  const link = name => `<button class="pg-link" data-account="${escAttr(name)}">${esc(name)}</button>`;
  function journalName(name) {
    const [parent, detail] = name.split('—');
    return link(parent) + (detail ? '—' + esc(detail) : '');
  }
  const assumptions = '示例仅列核心分录，未列税费另行判断。各行按所列条件选用。';
  function scenario(id, expanded = false) {
    const c = cases[id];
    return `<details class="pg-scenario" ${expanded ? 'open' : ''}>
      <summary>${esc(c.title)}<span>${esc(c.accounts[0])}</span></summary>
      <div class="pg-case-body"><p>${esc(c.when)}</p>
        <table><caption>分录示例 · 本库整理</caption>
          <thead><tr><th scope="col">环节</th><th scope="col">借方</th><th scope="col">贷方</th></tr></thead>
          <tbody>${c.entries.map(e => `<tr><th scope="row">${esc(e.step)}</th>
            <td>${journalName(e.debit)}</td><td>${journalName(e.credit)}</td></tr>`).join('')}</tbody>
        </table>
        <small>${assumptions}</small>
        <p class="pg-check"><strong>复核</strong>${esc(c.check)}</p>
        <div class="pg-actions"><b>财政部依据</b><button data-copy-case="${id}">复制分录和依据</button></div>
        ${c.refs.map((k, i) => quoteHTML(k, expanded && i === 0)).join('')}
      </div></details>`;
  }

  const appendixUrl = 'https://www.mof.gov.cn/zhengwuxinxi/caizhengxinwen/200805/t20080519_24574.htm';
  const appendixLabel = name => `财政部《企业会计准则——应用指南》（财会〔2006〕18号）附录《会计科目和主要账务处理》“${name}”条目`;

  function memo(name, caseId) {
    let lines;
    if (caseId != null) {
      const c = cases[caseId];
      lines = [c.title, c.when, assumptions,
        ...c.entries.map(e => `${e.step}　借　${e.debit}　贷　${e.credit}`),
        '复核　' + c.check, ...c.refs.map(quoteText)];
    } else {
      const a = accounts[name];
      lines = [[name, a.kind].filter(Boolean).join(' · '), a.scope, '借方　' + a.debit,
        '贷方　' + a.credit, '期末　' + a.balance, '复核　' + a.check, ...a.refs.map(quoteText)];
      if (a.appendix) lines.push('纸本查阅　' + appendixLabel(name) + '。涉及修订请按后续文件核对。');
    }
    return ['企业会计准则 · 实务整理', ...lines].join('\n\n');
  }

  async function copy(text, target) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('已复制到剪贴板', '✓', 1500);
    } catch {
      const box = document.createElement('textarea');
      box.className = 'pg-copy';
      box.setAttribute('aria-label', '可手动复制的文字');
      box.readOnly = true;
      box.value = text;
      target.parentElement.after(box);
      box.focus();
      box.select();
      box.onblur = () => box.remove();
      showToast('请复制已选中的文字。', 'i');
    }
  }

  function comparisonPair(query) {
    const text = normalize(query.replace(/[、/／,，]/g, '和'))
      .replace(/^(?:对比|比较|区分|如何区分|怎么区分)/, '')
      .replace(/(?:有什么区别|有何区别|区别是什么|区别|差异|怎么区分|如何区分|如何选择|怎么选|对比|比较)$/, '');
    for (const sep of text.matchAll(/和|与|vs|还是|或者|及/g)) {
      const left = names.get(text.slice(0, sep.index));
      const right = names.get(text.slice(sep.index + sep[0].length));
      if (left && right && left !== right) return [left, right];
    }
    return null;
  }

  function compare(name, other, showBoth = false) {
    const rows = [['适用情况', 'scope'], ['借方', 'debit'], ['贷方', 'credit'], ['期末', 'balance'], ['复核', 'check']];
    return `<table><thead><tr><th scope="col">科目</th><th scope="col">${showBoth ? link(name) : esc(name)}</th>
        <th scope="col">${link(other)}</th></tr></thead><tbody>
      ${rows.map(([label, key]) => `<tr><th scope="row">${label}</th>
        <td>${esc(accounts[name][key])}</td><td>${esc(accounts[other][key])}</td></tr>`).join('')}
      </tbody></table>
      ${(showBoth ? [name, other] : [other]).map(n =>
        `<b>${esc(n)} · 财政部依据</b>${accounts[n].refs.map(k => quoteHTML(k, false)).join('')}`).join('')}`;
  }

  function comparison(name, other, showBoth = false) {
    return `<details class="pg-compare" ${showBoth ? 'open data-both' : ''}><summary>对比「${esc(name)}」与「${esc(other)}」</summary>
        <label>更换对比科目 <select data-compare="${escAttr(name)}">
          ${SUBTREE.map(g => `<optgroup label="${escAttr(g.cls)}类">${g.items.filter(x => x.name !== name).map(x =>
            `<option value="${escAttr(x.name)}" ${x.name === other ? 'selected' : ''}>${esc(x.code)} ${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}
        </select></label><div class="pg-pair">${compare(name, other, showBoth)}</div>
      </details>`;
  }

  function account(s) {
    const a = accounts[s.name];
    const ids = cases.flatMap((c, id) => c.accounts.includes(s.name) ? [id] : [])
      .sort((x, y) => cases[x].accounts.indexOf(s.name) - cases[y].accounts.indexOf(s.name));
    return `<section class="pg pg-account">
      <div class="pg-actions"><span class="pg-overline">${esc(s.cls)}类 · ${esc(a.kind || '会计科目')}${s.code ? '　目录编号 ' + esc(s.code) : ''}</span>
        <button data-copy-account="${escAttr(s.name)}">复制要点和依据</button></div>
      <h1>${esc(s.name)}</h1>
      ${/历史|报表项目|计量项目/.test(a.kind || '') ? `<div class="pg-notice">${a.kind === '历史科目' ? '以下借贷说明用于查阅旧账，处理新业务请先核对适用准则。' : '以下为项目变动说明，记账时使用对应明细科目。'}</div>` : ''}
      <p class="pg-scope">${esc(a.scope)}</p>
      <div class="pg-dc"><div><b>借方</b>${esc(a.debit)}</div><div><b>贷方</b>${esc(a.credit)}</div></div>
      <p class="pg-balance"><strong>期末</strong>${esc(a.balance)}</p>
      <p class="pg-check"><strong>复核</strong>${esc(a.check)}</p>
      <small>以上为本库实务整理，编号沿用原目录。请按企业账套和适用准则核对。</small>
      ${comparison(s.name, a.compare)}
      ${ids.length ? `<h2>业务判断与分录 <small>${ids.length}</small></h2>${ids.map(id => scenario(id)).join('')}` : ''}
      <h2>财政部原文摘录 <small>${a.refs.length}</small></h2>
      ${a.refs.map((k, i) => quoteHTML(k, i === 0)).join('')}
      ${a.appendix ? `<p class="pg-source">纸本查阅　${esc(appendixLabel(s.name))}。涉及修订请按后续文件核对。
        <a href="${appendixUrl}" target="_blank" rel="noopener">财政部发布说明 ↗</a></p>` : ''}
      </section>`;
  }

  function shortcuts() {
    return `<div class="pg pg-quick">
      ${['预收货款', '押金', '货到票未到', '合同资产减值', '差旅费报销', '销售运费'].map(q =>
      `<button data-search="${q}">${q}</button>`).join('')}</div>`;
  }

  function directory() {
    return `<section class="pg pg-directory">
      <span class="pg-overline">企业会计准则 · 会计科目</span>
      <h1>这笔业务怎么记？</h1>
      <p>在顶部输入业务、科目或编号，查核算范围、借贷方向和财政部依据。</p>
      ${shortcuts()}
      <h2>常见业务 <small>${cases.length} 个分录示例</small></h2>
      <div class="pg-tiles">${[0, 2, 4, 7, 10, 11].map(id => `<button data-case="${id}">${esc(cases[id].title)}<span>→</span></button>`).join('')}</div>
      <details class="pg-all"><summary>浏览全部业务</summary>
        ${cases.map((c, id) => `<button data-case="${id}">${esc(c.title)}</button>`).join('')}
      </details>
      <h2>按科目查 <small>${subjects.length} 个科目及相关项目</small></h2>
      ${SUBTREE.map(g => `<details class="pg-group"><summary>${esc(g.cls)}类 <small>${g.items.length}</small></summary>
        <div class="pg-tiles">${g.items.map(s => `<button data-account="${escAttr(s.name)}">${esc(s.name)} <small>${esc(s.code || accounts[s.name].kind || '')}</small></button>`).join('')}</div>
      </details>`).join('')}
      </section>`;
  }

  function results(subj, scenarios, query = '') {
    const pair = comparisonPair(query);
    const table = pair ? comparison(pair[0], pair[1], true) : '';
    if (!subj.length && !scenarios.length) return '';
    const list = subj.map(s => `<button class="pg-match" data-account="${escAttr(s.name)}">
      <b>${esc(s.name)}</b> <small>${esc(s.code)}　${esc(accounts[s.name].kind || s.cls + '类')}</small>
      <span>${esc(accounts[s.name].scope)}</span></button>`);
    const codeNote = subj[0]?.code === '4301' && subj[1]?.name === '专项储备'
      ? '<p class="pg-notice">原目录把 4301 用于其他综合收益，财政部《企业会计准则解释第3号》第三项使用“4301 专项储备”。请核对本企业科目表。</p>' : '';
    const subjectsHTML = list.length ? `<h2>相关科目 <small>${list.length}</small></h2>
      ${codeNote}${list.slice(0, 4).join('')}${list.length > 4 ? `<details><summary>展开其余 ${list.length - 4} 项</summary>${list.slice(4).join('')}</details>` : ''}` : '';
    const caseHTML = scenarios.length ? `<h2>业务判断与分录 <small>${scenarios.length}</small></h2>
      ${scenarios.length > 1 ? '<p>有几种可能的处理方式。请选择符合实际情况的业务，查看分录和依据。</p>' : ''}
      ${scenarios.map((id, i) => scenario(id, i === 0 && scenarios.length === 1)).join('')}` : '';
    return `<div class="pg pg-results">${table}${subj[0]?.sc === 300 ? subjectsHTML + caseHTML : caseHTML + subjectsHTML}</div>`;
  }

  return {find, account, results, directory, shortcuts, compare, copy, memo, quoteText};
})();

document.getElementById('content').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const d = button.dataset;
  if (d.account) showSubj(d.account);
  if (d.article) showSubjItem(+d.article);
  if (d.case) searchFor(PRACTICE.cases[d.case].title);
  if (d.directory != null) openDirectory('subj');
  if (d.copyAccount) Guide.copy(Guide.memo(d.copyAccount), button);
  if (d.copyCase) Guide.copy(Guide.memo(null, d.copyCase), button);
  if (d.quote) Guide.copy(Guide.quoteText(d.quote), button);
});
document.getElementById('content').addEventListener('change', e => {
  if (!e.target.matches('[data-compare]')) return;
  const name = e.target.dataset.compare;
  const other = e.target.value;
  const parent = e.target.closest('.pg-compare');
  parent.querySelector('summary').textContent = `对比「${name}」与「${other}」`;
  parent.querySelector('.pg-pair').innerHTML = Guide.compare(name, other, parent.hasAttribute('data-both'));
});
