import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build import read
from practice import citations, compile_practice


class PracticeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.records = read('data')
        for repair in read('repairs'):
            cls.records[repair['index']]['t'] = repair['text']
        cls.groups = read('subtree')
        cls.practice = compile_practice(cls.records, cls.groups, read)
        cls.subjects = {s['name']: s for g in cls.groups for s in g['items']}

    def test_coverage_and_references(self):
        self.assertEqual(len(self.groups), 6)
        self.assertEqual(self.subjects.keys(), self.practice['accounts'].keys())
        for name, note in self.practice['accounts'].items():
            with self.subTest(name=name):
                for k in note['refs']:
                    ref = self.practice['evidence'][k]
                    self.assertTrue(ref['url'].startswith('https://'))
                    self.assertTrue(ref['quote'])
                    if 'article' in ref:
                        self.assertIn(ref['article'], self.subjects[name]['items'])

    def test_repaired_links_are_bidirectional(self):
        for index, names in {
            1715: ['管理费用', '其他收益', '营业外支出'],
            1724: ['合同资产减值准备', '资产减值损失'],
            1725: ['预收账款', '合同负债'],
            1771: ['主营业务成本', '预计负债'],
            1848: ['专项储备']
        }.items():
            for name in names:
                self.assertIn(name, self.records[index]['sub'])
                self.assertIn(index, self.subjects[name]['items'])
        self.assertNotIn('无形资产', self.records[1715]['sub'])
        self.assertNotIn(1715, self.subjects['固定资产']['items'])
        self.assertIn(1715, self.subjects['固定资产']['legacy'])
        self.assertIn('4301 专项储备', self.records[1848]['t'])

    def test_historical_sources_keep_scope_warnings(self):
        for key in ('948', '949', '960', '974'):
            self.assertIn('历史依据', self.practice['evidence'][key]['review'])
        self.assertIn('2026年版', self.practice['evidence']['1056']['review'])

    def test_drafts_misaligned_quotes_and_unofficial_links_are_rejected(self):
        record = self.records[1724]
        doc = {'url': record['u'], 'title': '实施问答', 'kind': '实施问答', 'text': record['t']}
        quote = {'0': record['t']}
        with self.assertRaises(ValueError):
            citations([record], quote, [], [{**doc, 'kind': '征求意见稿'}])
        with self.assertRaises(ValueError):
            citations([record], {'0': '错引'}, [], [doc])
        with self.assertRaises(ValueError):
            citations([], {}, [{'url': 'https://example.org/guidance'}], [])

    def test_new_snapshot_does_not_rewrite_a_quote(self):
        record = self.records[1725]
        doc = {'url': record['u'], 'title': '实施问答', 'kind': '实施问答', 'text': '修订后内容'}
        result = citations([record], {'0': record['t']}, [], [doc])['0']
        self.assertEqual(result['quote'], record['t'])
        self.assertIn('未匹配', result['review'])

    def test_impairment_entries(self):
        entries = {c['title']: c['entries'][0] for c in self.practice['cases']}
        for title, debit, credit in [
            ('合同资产计提减值', '资产减值损失', '合同资产减值准备'),
            ('应收账款预计收不回来', '信用减值损失', '坏账准备'),
            ('保证类质保预计支出', '主营业务成本', '预计负债')
        ]:
            self.assertEqual((entries[title]['debit'], entries[title]['credit']), (debit, credit))

    def test_page_ranges_and_verbatim_content(self):
        evidence = self.practice['evidence']
        credit = evidence['信用减值']
        self.assertEqual(credit['location'], '第 12–13 页')
        self.assertTrue(credit['url'].endswith('#page=12'))
        self.assertIn('“信用减值损失”科目', credit['quote'])
        self.assertIn('信用减值', self.practice['accounts']['信用减值损失']['refs'])

    def test_snapshot_change_keeps_historical_warning(self):
        record = self.records[948]
        doc = {'url': record['u'], 'title': record['d'], 'kind': record['k'], 'text': '新内容'}
        ref = citations([record], {'0': read('excerpts')['948']}, [], [doc])['0']
        self.assertIn('未匹配', ref['review'])
        self.assertIn('历史依据', ref['review'])

    def test_offline_export_keeps_gate_and_embeds_sources(self):
        from export_offline import render
        page = render()
        self.assertIn('id="gate"', page)
        self.assertIn('window.KB_SNAPSHOT = ', page)
        self.assertIn('"offline":true', page)
        self.assertIn('const PRACTICE = ', page)
        self.assertIn('"data/library.json":', page)
        self.assertNotIn('<script src=', page)
        self.assertNotIn('href="assets/', page)
