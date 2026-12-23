const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const script = file => fs.readFileSync(path.join(__dirname, '..', 'assets', file), 'utf8');
const sandbox = {
  document: {getElementById: () => ({addEventListener() {}})},
  esc: String, escAttr: String
};
const {Guide, SUBTREE, PRACTICE} = vm.runInNewContext(
  script('data.js') + '\n' + script('practice.js') + '\n;({Guide, SUBTREE, PRACTICE})', sandbox);

test('每个科目均能用名称和已有编号找到，详情包含可核对引文', () => {
  for (const s of SUBTREE.flatMap(g => g.items)) {
    assert.equal(Guide.find(s.name).subj[0].name, s.name);
    assert.equal(Guide.find(s.name).subj[0].sc, 300);
    if (s.code) assert.equal(Guide.find(s.code).subj[0].name, s.name);
    assert.match(Guide.account(s), /财政部原文/);
    assert.match(Guide.memo(s.name), /https:\/\/\w+\.mof\.gov\.cn\//);
  }
  assert.equal(Guide.find('科目编号 １１２２').subj[0].name, '应收账款');
  assert.deepEqual(Array.from(Guide.find('4301').subj, s => s.name), ['其他综合收益', '专项储备']);
});

test('自然语言按付款人、收款人和业务目的排序', () => {
  for (const [q, expected] of [
    ['客户预付了货款怎么做分录', '合同负债'], ['给供应商预付货款', '预付账款'],
    ['付给房东的押金', '其他应收款'], ['收到客户可退的押金', '其他应付款'],
    ['收到供应商退回的押金', '其他应收款'], ['预收租金', '预收账款'], ['收到当月租金', '其他业务收入'],
    ['支付房租', '租赁负债'], ['合同资产减值', '资产减值损失'],
    ['应收账款减值', '信用减值损失'], ['货到票未到怎么入账', '应付账款'],
    ['残保金计入什么科目', '管理费用'], ['销售运费', '合同履约成本'],
    ['购入原材料发生的运输费', '原材料'], ['采购运费', '原材料'], ['计提工资', '应付职工薪酬']
  ]) {
    const {subj, scenarios} = Guide.find(q);
    assert.equal(subj[0].name, expected, q);
    assert.equal(scenarios.length, 1, q);
  }
  assert.equal(Guide.find('押金').scenarios.length, 2);
  assert.equal(Guide.find('运费').scenarios.length, 2);
  assert.equal(Guide.find('收到租金').scenarios.length, 2);
  assert.equal(Guide.find('房租').scenarios.length, 4);
  assert.equal(Guide.find('财会〔2017〕7号').subj.length, 0);
  assert.equal(Guide.find('未收录的随机字符串xyz').subj.length, 0);
});

test('每条业务入口均定位到自身，工作底稿带条件、分录和出处', () => {
  PRACTICE.cases.forEach((c, id) => {
    assert.deepEqual(Array.from(Guide.find(c.title).scenarios), [id], c.title);
    const memo = Guide.memo(null, id);
    assert.ok(memo.includes(c.when));
    assert.ok(memo.includes(c.entries[0].debit) && memo.includes(c.entries[0].credit));
    assert.ok(memo.includes(PRACTICE.evidence[c.refs[0]].url));
  });
});

test('查询两个科目的区别时直接对比，保留两边的依据', () => {
  for (const q of ['合同资产与应收账款有什么区别', '合同资产 vs 应收账款', '合同资产、应收账款']) {
    const {subj, scenarios} = Guide.find(q);
    const html = Guide.results(subj, scenarios, q);
    assert.match(html, /open data-both/);
    assert.match(html, /合同资产 · 财政部依据/);
    assert.match(html, /应收账款 · 财政部依据/);
  }
  const pair = '应交税费与税金及附加有什么区别';
  assert.match(Guide.results(Guide.find(pair).subj, [], pair), /open data-both/);
  const {subj, scenarios} = Guide.find('应收账款减值');
  assert.doesNotMatch(Guide.results(subj, scenarios, '应收账款减值'), /data-both/);
});
