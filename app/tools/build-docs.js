// 把使用说明、Pitch、测试记录转成网页，放在演示域名的 /docs/ 下（评委在国内打开 GitHub 可能慢、图片出不来）。
// 改了 docs/ 里这几份 Markdown 以后跑一次：cd app && node tools/build-docs.js，生成的 docs/site/ 一起提交。
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const DOCS = path.join(__dirname, '..', '..', 'docs');
const OUT = path.join(DOCS, 'site');
const GH = 'https://github.com/dengfeng-0908/ai-for-good-canteen/blob/main/';
const PAGES = [
  ['pitch.md', '项目 Pitch'], ['usage.md', '使用说明'], ['usage-volunteer.md', '取件和清点 · 一页说明'],
  ['test-record.md', '测试记录'], ['tech-note.md', '技术说明'], ['test/acceptance-20261208.md', '验收自查记录'],
];
const built = new Set(PAGES.map(([f]) => f));
const nav = depth => {
  const up = '../'.repeat(depth);
  return `<nav class="doc-nav"><a class="brand" href="/try">长辈食堂 · 物资登记与对账</a><span><a href="${up}pitch.html">项目 Pitch</a><a href="${up}usage.html">使用说明</a><a href="${up}test-record.html">测试记录</a><a href="/try">打开演示 ›</a></span></nav>`;
};
for (const [file, title] of PAGES) {
  const src = path.join(DOCS, file);
  let html = execFileSync('pandoc', [src, '-f', 'gfm', '-t', 'html5', '-s', '--metadata', `pagetitle=${title} · 长辈食堂物资登记与对账`, '-c', '/static/css/docs.css'], { encoding: 'utf8' });
  const dir = path.dirname(file);
  // 站内链接：转成网页的几份改指 .html，其余 Markdown 和原始记录（.txt、.json，演示站不给）指 GitHub；示意图指演示站自带的副本
  html = html.replace(/href="([^":#]+\.(?:md|txt|json))(#[^"]*)?"/g, (m, target, hash = '') => {
    const rel = path.posix.normalize(path.posix.join(dir, target));
    return built.has(rel) ? `href="${target.replace(/\.md$/, '.html')}${hash}"` : `href="${GH}docs/${rel}${hash}"`;
  });
  html = html.replace(/(href|src)="\.\.\/samples\/images\/([\w.-]+\.png)"/g, '$1="/static/demo/$2"');
  html = html.replace(/<body>/, `<body>\n${nav(dir === '.' ? 0 : dir.split('/').length)}\n<main>`).replace(/<\/body>/, '</main>\n</body>');
  const out = path.join(OUT, file.replace(/\.md$/, '.html'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log(`  ${file} → docs/site/${path.relative(OUT, out)}`);
}
