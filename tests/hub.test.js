const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'assets/hub.js'), 'utf8');
const example = [{id:'abc', title:'准则', text:'准则内容', attachments:[]}];
const status = {checked:'2026-12-23T00:00:00Z', complete:true, sources:[], errors:[]};
const json = value => ({ok: true, json: async () => value});
const failure = {ok: false, status: 502};
const tick = () => new Promise(resolve => setImmediate(resolve));

function workspace(fetch) {
  const elements = {};
  function element(id) {
    return elements[id] ??= {
      classList:{remove(){}}, style:{}, addEventListener(){}, before(){},
      querySelector: element, insertAdjacentHTML(where, s) { this.innerHTML = s + this.innerHTML; }
    };
  }
  const ctx = {
    fetch, window:{}, AbortController, clearTimeout,
    setTimeout: (fn, ms) => ms < 1000 ? setTimeout(fn, 0) : setTimeout(fn, ms),
    S:{}, _q:{}, _obs:null, doSearch(){}, syncSearchUI(){}, closeSug(){},
    STAT:{sb:156, library:231, changes:363}, PRACTICE:{cases:[]}, DATA:[],
    Guide:{shortcuts:()=>''},
    document:{body:element('body'), getElementById:element, createElement:element, addEventListener(){}}
  };
  const api = vm.runInNewContext(code + '\n;({loadHubFile, H, hub})', ctx);
  return {...api, element};
}

test('工作台同步显示，首次只请求检查状态，失败后可恢复', async () => {
  const seen = [];
  let broken = true;
  const {element, hub} = workspace(async u => {
    seen.push(u);
    return broken ? {ok:false, status:404} : json(status);
  });
  assert.match(element('hubview').innerHTML, /科目速查/);
  await tick();
  assert.deepEqual(seen, ['update_status.json']);
  assert.match(element('.hub-status').outerHTML, /重试/);
  broken = false;
  await hub('home');
  assert.doesNotMatch(element('.hub-status').outerHTML, /重试/);
});

test('同一资料并发请求只下载一份，遇到 502 自动补试', async () => {
  let calls = 0;
  const {H, loadHubFile} = workspace(async u => {
    if (u.startsWith('update_status')) return json(status);
    return ++calls === 1 ? failure : json(example);
  });
  await tick();
  await Promise.all([loadHubFile('library'), loadHubFile('library')]);
  await loadHubFile('library');
  assert.equal(calls, 2);
  assert.equal(H.library[0].id, 'abc');
});

test('版本日志故障不影响资料库，下一次访问可重试', async () => {
  let broken = true;
  const {element, hub} = workspace(async u => {
    if (u.startsWith('update_status')) return json(status);
    if (u.includes('changes.json')) return broken ? failure : json([]);
    if (u.includes('library.json')) return json(example);
    return json([]);
  });
  await hub('changes');
  assert.match(element('hubview').innerHTML, /版本记录暂时无法读取/);
  await hub('library');
  assert.match(element('libresults').innerHTML, /准则内容/);
  broken = false;
  await hub('changes');
  assert.doesNotMatch(element('hubview').innerHTML, /暂时无法读取/);
});

test('损坏的响应不能覆盖缓存，重试成功后恢复正常展示', async () => {
  let value = example;
  const {loadHubFile, H, hub, element} = workspace(async u => json(u.startsWith('update_status') ? status : value));
  await hub('library');
  value = {error:'bad gateway'};
  await assert.rejects(loadHubFile('library', true), /格式异常/);
  assert.equal(H.library[0].id, 'abc');
  await hub('library');
  assert.match(element('hubview').innerHTML, /暂用上次读取/);
  value = [{...example[0], id:'def'}];
  await hub('library');
  assert.equal(H.library[0].id, 'def');
});

test('慢请求不能覆盖后来打开的页面', async () => {
  let done;
  const {element, hub} = workspace(u => u.startsWith('update_status')
    ? json(status) : new Promise(resolve => {done = resolve;}));
  const older = hub('library');
  await hub('home');
  done(json(example));
  await older;
  assert.match(element('hubview').innerHTML, /科目速查/);
});
