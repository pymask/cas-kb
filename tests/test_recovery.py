"""Exercise request scheduling and preservation of good copies without network I/O."""
import sys
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import Mock, patch

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import upd_status as updater

BASE = 'https://kjs.mof.gov.cn/'
ARTICLE = BASE + 't20201211_3634035.htm'
CONTENT = '<div class="TRS_Editor">' + '实施问答的正文。' * 8 + '</div>'


def page(body):
    response = requests.Response()
    response.status_code = 200
    response._content = body.encode()
    return response


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        timer = patch('upd_status.time.sleep')
        self.sleep = timer.start()
        self.addCleanup(timer.stop)
        self.reader = updater.OfficialReader()
        self.addCleanup(self.reader.close)
        self.calls = Counter()

    def run_requests(self, replies):
        def respond(url, **kwargs):
            self.calls[url] += 1
            reply = replies[url]
            if isinstance(reply, list):
                reply = reply.pop(0)
            if isinstance(reply, Exception):
                raise reply
            return page(reply), url
        fake = patch('upd_status.fetch_once', side_effect=respond)
        fake.start()
        self.addCleanup(fake.stop)

    def test_deferred_index_recovers_and_traverses_children(self):
        child = BASE + 'new/'
        self.run_requests({
            BASE: [requests.Timeout()] * 3 + ['<a href="new/">专题</a>'],
            child: f'<a href="{ARTICLE}">实施问答</a>'
        })
        cfg = {'keywords': '问答', 'feeds': [
            {'urls': [BASE], 'prefix': BASE, 'depth': 1, 'kind': '实施问答'}]}
        found, errors, reports = updater.discover(cfg, 2, self.reader)
        self.assertEqual(errors, [])
        self.assertEqual(list(found), [ARTICLE])
        self.assertEqual([x['url'] for x in reports if x['ok']], [BASE, child])
        self.assertEqual(self.calls, {BASE: 4, child: 1})
        self.assertEqual(self.reader.recovered, 1)
        self.assertTrue(44 < self.sleep.call_args.args[0] <= 45)

    def test_recheck_only_failed_documents(self):
        good, gone = BASE + 'new.htm', BASE + 'gone.htm'
        self.run_requests({
            ARTICLE: [requests.HTTPError(response=Mock(status_code=502))] * 3 + [CONTENT],
            good: CONTENT, gone: requests.HTTPError('404', response=Mock(status_code=404))
        })
        docs, errors = updater.collect_documents(
            [{'url': u} for u in [ARTICLE, good, gone]], {}, self.reader)
        self.assertEqual({d['url'] for d in docs}, {good, ARTICLE})
        self.assertEqual([e['url'] for e in errors], [gone])
        self.assertFalse(errors[0]['transient'])
        self.assertEqual(self.calls, {ARTICLE: 4, good: 1, gone: 1})
        self.assertEqual((self.reader.backlog, self.reader.recovered), (1, 1))

    def test_recheck_only_failed_attachment(self):
        self.run_requests({
            ARTICLE: CONTENT + '<a href="a.doc">附件A</a><a href="b.doc">附件B</a>',
            BASE+'a.doc': 'original',
            BASE+'b.doc': [requests.Timeout()] * 3 + ['updated']
        })
        with patch('upd_status.word_text', return_value='有效附件文字' * 10):
            docs, errors = updater.collect_documents([{'url': ARTICLE}], {ARTICLE: {}}, self.reader)
        self.assertFalse(errors)
        self.assertEqual(self.calls, {ARTICLE: 1, BASE+'a.doc': 1, BASE+'b.doc': 4})
        self.assertEqual([f['status'] for f in docs[0]['attachments']], ['extracted'] * 2)
        self.assertEqual(self.reader.recovered, 1)

    def test_unreadable_attachment_preserves_previous_version(self):
        self.run_requests({ARTICLE: CONTENT + '<a href="file.pdf">下载</a>', BASE+'file.pdf': requests.Timeout()})
        docs, errors = updater.collect_documents([{'url': ARTICLE}], {ARTICLE: {}}, self.reader)
        self.assertFalse(docs)
        self.assertEqual(len(errors), 1)
        self.assertEqual(errors[0]['url'], BASE+'file.pdf')
        self.assertTrue(errors[0]['transient'])
        self.assertEqual(self.calls[BASE+'file.pdf'], 4)

    def test_deadline_leaves_time_to_publish_the_error_log(self):
        self.reader.deadline = 0
        self.run_requests({ARTICLE: CONTENT})
        docs, errors = updater.collect_documents([{'url': ARTICLE}], {}, self.reader)
        self.assertFalse(docs or self.calls)
        self.assertIn('时间上限', errors[0]['error'])
        self.assertFalse(errors[0]['transient'])

    def test_recovered_document_does_not_hide_new_attachment_failure(self):
        self.run_requests({
            ARTICLE: [requests.Timeout()] * 3 + [CONTENT + '<a href="file.doc">附件</a>'],
            BASE+'file.doc': requests.HTTPError('404', response=Mock(status_code=404))
        })
        docs, errors = updater.collect_documents([{'url': ARTICLE}], {ARTICLE: {}}, self.reader)
        self.assertFalse(docs)
        self.assertEqual(errors[0]['url'], BASE+'file.doc')
        self.assertFalse(errors[0]['transient'])
