import { appendDictated, htmlToMarkdown, markdownToHtml, previewOf, titleFrom } from '../markdown';
import { byRecent, sectionFor } from '../queries';

describe('htmlToMarkdown', () => {
  it('turns the web editor HTML into Markdown a person can edit', () => {
    const html =
      '<h2>Problem</h2><p>Bakeries waste <strong>20%</strong> of bread &amp; pastries.</p>' +
      '<ul><li><p>Cheap</p></li><li><p>Local <em>first</em></p><ul><li><p>nested</p></li></ul></li></ul>' +
      '<ol start="3"><li>three</li><li>four</li></ol><blockquote><p>quote</p></blockquote>' +
      '<p>A <a href="https://x.com">link</a>, <s>gone</s>, <u>kept</u> and <code>a&lt;b</code>.<br>Next line</p><hr><pre><code>x = 1\n</code></pre>';
    expect(htmlToMarkdown(html)).toBe(
      [
        '## Problem',
        'Bakeries waste **20%** of bread & pastries.',
        '- Cheap\n- Local *first*\n  - nested',
        '3. three\n4. four',
        '> quote',
        'A [link](https://x.com), ~~gone~~, <u>kept</u> and `a<b`.\nNext line',
        '---',
        '```\nx = 1\n```',
      ].join('\n\n'),
    );
  });

  it('keeps plain text and Markdown as they are', () => {
    expect(htmlToMarkdown('Just a thought\n\n- with a list')).toBe('Just a thought\n\n- with a list');
    expect(htmlToMarkdown(null)).toBe('');
    expect(htmlToMarkdown('<p></p>')).toBe('');
  });
});

describe('markdownToHtml', () => {
  it('writes HTML the web editor opens', () => {
    expect(markdownToHtml('## Problem\n\nWaste **20%**\nnext\n\n- a\n- b')).toBe(
      '<h2>Problem</h2>\n<p>Waste <strong>20%</strong><br>next</p>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul>',
    );
    expect(markdownToHtml('   ')).toBe('');
  });

  it('round-trips what the phone writes', () => {
    const md = '# Title\n\nOne **bold** idea.\n\n- first\n- second\n\n> quoted';
    expect(htmlToMarkdown(markdownToHtml(md))).toBe(md);
  });
});

describe('previews', () => {
  it('reads like a line of plain text', () => {
    expect(previewOf('## Problem\n\n- **Waste** of [bread](https://x)')).toBe('Problem Waste of bread');
  });

  it('names an untitled idea from its first line', () => {
    expect(titleFrom('\n\nA marketplace for leftover bread\nmore')).toBe('A marketplace for leftover bread');
    expect(titleFrom('')).toBe('New idea');
  });
});

describe('appendDictated', () => {
  it('continues a sentence or starts a paragraph', () => {
    expect(appendDictated('', 'Hello')).toBe('Hello');
    expect(appendDictated('First idea.  ', 'Second')).toBe('First idea. Second');
    expect(appendDictated('- a list', 'More')).toBe('- a list\n\nMore');
  });
});

describe('note dates', () => {
  const now = new Date(2026, 11, 7, 15, 0); // Monday 7 December 2026, local time

  it('groups like Apple Notes', () => {
    expect(sectionFor(new Date(2026, 11, 7, 9).toISOString(), now)).toBe('Today');
    expect(sectionFor(new Date(2026, 11, 6, 9).toISOString(), now)).toBe('Yesterday');
    expect(sectionFor(new Date(2026, 11, 2).toISOString(), now)).toBe('Previous 7 Days');
    expect(sectionFor(new Date(2026, 10, 20).toISOString(), now)).toBe('Previous 30 Days');
    expect(sectionFor(new Date(2025, 3, 1).toISOString(), now)).toBe('2025');
    expect(sectionFor(null, now)).toBe('Earlier');
  });

  it('reads server times without a zone as UTC', () => {
    const utc = new Date(Date.UTC(2026, 11, 7, 12, 30));
    const naive = utc.toISOString().replace('Z', '');
    expect(byRecent({ updatedAt: naive } as never, { updatedAt: utc.toISOString() } as never)).toBe(0);
  });
});
