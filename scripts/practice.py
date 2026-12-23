"""Compile reviewed account notes separately from the historical topic index."""
import re
from urllib.parse import urlsplit

from upd_status import canonical


def compact(text):
    return re.sub(r'\s+', '', text)


def official(url):
    url = canonical(url)
    if urlsplit(url).hostname not in {'kjs.mof.gov.cn', 'tfs.mof.gov.cn', 'www.mof.gov.cn'}:
        raise ValueError(f'科目引文须来自财政部 {url}')
    return url


def require(ok, label):
    if not ok:
        raise ValueError(f'科目资料校验失败 {label}')


def citations(records, excerpts, guidance, library):
    """Never repoint reviewed excerpts when the online document changes."""
    result = {}
    live = {doc['url']: doc for doc in library}
    bodies = {}
    for key, quote in excerpts.items():
        require(key.isdecimal() and int(key) < len(records), key)
        i = int(key)
        r = records[i]
        url = official(r['u'])
        doc = live[url]
        require(r['k'] in {'准则原文', '准则解释', '实施问答'}, key)
        require('征求意见' not in doc['kind'] + doc['title'] + r['d'] + doc.get('status', ''), key)
        require(quote.strip() and compact(quote) in compact(r['t']), f'引文与条文 {i} 不符')
        if url not in bodies:
            bodies[url] = [compact(t) for t in [doc['text'], *(a.get('text', '') for a in doc.get('attachments', []))]]
        ref = {'article': i, 'quote': quote, 'url': url}
        warnings = []
        if not any(compact(quote) in t for t in bodies[url]):
            warnings.append('最新采集文本未匹配此摘录，请核对原件')
        if r['d'].endswith('保险合同（2006年版）') or '第26号——再保险合同' in r['d']:
            warnings.append('历史依据，执行新保险合同准则后不再适用')
        elif r['d'].endswith('财务报表列报（2014年版）'):
            warnings.append('适用于尚未执行第30号准则2026年版的企业')
        if warnings:
            ref['review'] = '。'.join(warnings)
        result[key] = ref
    for pub in guidance:
        url = official(pub['url'])
        require('征求意见' not in pub['title'], pub['title'])
        for key, passage in pub['passages'].items():
            require(key not in result and passage['quote'].strip(), key)
            at = passage['at']
            if url.endswith('.pdf'):
                require(isinstance(at, int) and at > 0, key)
                end = passage.get('end', at)
                require(isinstance(end, int) and end >= at, key)
                link = f'{url}#page={at}'
                location = f'第 {at} 页' if end == at else f'第 {at}–{end} 页'
            else:
                require(isinstance(at, str) and at.strip(), key)
                link, location = url, at
            result[key] = dict(title=pub['title'], number=pub['number'], location=location,
                               quote=passage['quote'], url=link)
    return result


def compile_practice(records, subtree, read):
    accounts, cases = read('accounts'), read('scenarios')
    evidence = citations(records, read('excerpts'), read('guidance'), read('library'))
    groups = {g['cls']: g['items'] for g in subtree}
    for name, a in accounts.items():
        if 'cls' in a:
            groups[a['cls']].append({'name': name, 'code': '', 'cls': a['cls'], 'items': []})
    items = [s for g in subtree for s in g['items']]
    require(len(items) == len(accounts) and {s['name'] for s in items} == accounts.keys(), '目录覆盖')
    used = set()

    def validate_refs(obj, label):
        refs = obj['refs']
        require(refs and len(set(refs)) == len(refs) and set(refs) <= evidence.keys(), label)
        used.update(refs)

    for name, a in accounts.items():
        require(all(a[k].strip() for k in ['scope', 'debit', 'credit', 'check', 'balance']), name)
        require(a['compare'] != name and a['compare'] in accounts, name)
        validate_refs(a, name)
    for case in cases:
        title = case['title']
        require(case['keywords'] and case['when'] and case['check'] and case['entries'], title)
        require(case['accounts'] and set(case['accounts']) <= accounts.keys(), title)
        for entry in case['entries']:
            require(entry['step'] and entry['debit'] != entry['credit'], title)
            for side in ('debit', 'credit'):
                name = entry[side].split('—')[0]
                require(name in accounts and '报表项目' not in accounts[name].get('kind', ''), name)
        validate_refs(case, title)
    require(used == evidence.keys(), f'孤立引文 {evidence.keys() - used}')

    # Keep imported associations available for research, out of the primary
    # results. Many were assigned to an entire chapter or the wrong question.
    for r in records:
        r['sub'] = []
    for s in items:
        name = s['name']
        refs = [evidence[k] for k in accounts[name]['refs']]
        direct = [ref['article'] for ref in refs if 'article' in ref]
        mentions = [i for i, r in enumerate(records) if name in r['t'] or name in r['q']]
        indices = list(dict.fromkeys(direct + mentions))
        s['legacy'] = sorted(set(s['items']) - set(indices))
        s['items'] = indices
        s['n'] = len(indices)
        for i in indices:
            records[i]['sub'].append(name)
    return {'accounts': accounts, 'cases': cases, 'evidence': evidence}
