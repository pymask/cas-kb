"""Online, opt-in verification for the manually excerpted Ministry documents."""
import io
import json
import re
from pathlib import Path

from pypdf import PdfReader

from practice import compact, official, require
from upd_status import fetch, html, extract


def pdf_pages(content):
    pages = PdfReader(io.BytesIO(content)).pages
    # The Ministry's report templates put a page number on its own line.
    return [compact(re.sub(rf'^\s*{i}[ \t]*\n', '', p.extract_text(), count=1))
            for i, p in enumerate(pages, 1)]


def verify():
    path = Path(__file__).resolve().parents[1] / 'data/guidance.json'
    for doc in json.loads(path.read_text()):
        response, url = fetch(official(doc['url']))
        official(url)
        if doc['url'].endswith('.pdf'):
            pages = pdf_pages(response.content)
        else:
            body = compact(extract(html(response)))
        for key, item in doc['passages'].items():
            quote = compact(item['quote'])
            if doc['url'].endswith('.pdf'):
                start, end = item['at'], item.get('end', item['at'])
                require(1 <= start <= end <= len(pages), key)
                text = ''.join(pages[start - 1:end])
                offset = text.find(quote)
                require(0 <= offset < len(pages[start - 1]) and
                        offset + len(quote) > len(text) - len(pages[end - 1]), key)
            else:
                require(quote in body, f"{key} · {doc['title']} · {item['at']}")
        print(doc['number'], len(doc['passages']), '条摘录核验通过')


if __name__ == '__main__':
    verify()
