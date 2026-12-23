"""Export a single HTML file with the same reviewed data and access prompt."""
import argparse
import json
from pathlib import Path

from bs4 import BeautifulSoup

from build import ROOT, build


def render():
    page = BeautifulSoup((ROOT / 'index.html').read_text(), 'html.parser')
    page.title.string += ' · 离线版'
    snapshot = {}
    for key in ('library', 'changes', 'sources', 'quality', 'comparisons', 'checks'):
        path = f'data/{key}.json'
        snapshot[path] = json.loads((ROOT / path).read_text())
    status = json.loads((ROOT / 'update_status.json').read_text())
    snapshot['update_status.json'] = dict(status, offline=True)
    payload = json.dumps(snapshot, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    inline = page.new_tag('script')
    inline.string = f'window.KB_SNAPSHOT = {payload};'
    page.head.append(inline)
    for tag in page.select('script[src],link[rel="stylesheet"]'):
        path = tag.get('src') or tag['href']
        if not path.startswith('assets/'):
            # The optional KaTeX CDN is unavailable in an offline reader.
            tag.decompose()
            continue
        name = 'script' if tag.name == 'script' else 'style'
        content = (ROOT / path).read_text()
        if f'</{name}' in content.lower():
            raise ValueError(f'不能安全内嵌 {path}')
        replacement = page.new_tag(name)
        replacement.string = content
        tag.replace_with(replacement)
    return str(page)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, nargs='?', default=ROOT / 'cas-kb-offline.html')
    args = parser.parse_args()
    if args.output.resolve() == ROOT / 'index.html' or args.output.suffix.lower() != '.html':
        parser.error('请指定单独的 .html 输出文件')
    build()
    args.output.write_text(render(), encoding='utf-8')
    print(args.output)
