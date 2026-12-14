#!/usr/bin/env node
/**
 * 静态站产物组装与校验（零依赖，Node 18+）。
 *
 * 页面结构（语言目录 + 设备前缀）：
 *   src/pages/index.html       中文桌面
 *   src/pages/about.html
 *   src/pages/m-index.html     中文移动
 *   src/pages/m-about.html
 *   src/pages/en/index.html    英文桌面
 *   src/pages/en/about.html
 *   src/pages/en/m-index.html  英文移动
 *   src/pages/en/m-about.html
 *
 * 用法：node tools/build-static.mjs
 *
 * 输入：src/pages/**、src/assets/**、src/robots.txt、CNAME（根目录）、brand.json（siteUrl 用于 sitemap）
 * 输出：dist/（每次全量重建），含自动生成的 sitemap.xml
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const root = process.cwd();
const srcDir = join(root, 'src');
const pagesDir = join(srcDir, 'pages');
const assetsDir = join(srcDir, 'assets');
const distDir = join(root, 'dist');

const errors = [];
const warnings = [];
const fail = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

function countFiles(dir) {
  return readdirSync(dir).reduce((n, f) => {
    const p = join(dir, f);
    return n + (statSync(p).isDirectory() ? countFiles(p) : 1);
  }, 0);
}

function walkHtml(dir, base = '') {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walkHtml(join(dir, entry.name), rel));
    else if (entry.name.endsWith('.html')) out.push(rel);
  }
  return out;
}

if (!existsSync(pagesDir)) {
  console.error('✘ 缺少 src/pages 目录，无法构建');
  process.exit(1);
}

// 1. 全量重建 dist，递归复制页面
rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });
cpSync(pagesDir, distDir, { recursive: true });

const pages = walkHtml(pagesDir);

// 2. 复制资源与固定文件
if (existsSync(assetsDir)) {
  cpSync(assetsDir, join(distDir, 'assets'), { recursive: true });
}
writeFileSync(join(distDir, '.nojekyll'), '');
if (existsSync(join(srcDir, 'robots.txt'))) {
  cpSync(join(srcDir, 'robots.txt'), join(distDir, 'robots.txt'));
}
if (existsSync(join(root, 'CNAME'))) {
  cpSync(join(root, 'CNAME'), join(distDir, 'CNAME'));
}

// 3. 必备页面（中文站根）
for (const required of ['index.html', '404.html']) {
  if (!existsSync(join(distDir, required))) {
    fail(`缺少必备页面 dist/${required}（请在 src/pages/ 下提供）`);
  }
}

// 4. 规则检查 + 本地引用存在性 + 双端/双语配对
const BANNED = [
  { re: /file:\/\//i, msg: 'file:// 协议' },
  { re: /dummyimage\.com/i, msg: 'dummyimage 占位图' },
  { re: /href="#"(\s|>)/i, msg: 'href="#" 空链接' },
  { re: /["'(][A-Za-z]:\\/, msg: 'Windows 绝对路径' },
];
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

function pageDirOf(rel) {
  const slash = rel.lastIndexOf('/');
  return slash === -1 ? '' : rel.slice(0, slash + 1);
}

for (const rel of pages) {
  const file = join(distDir, rel);
  const html = readFileSync(file, 'utf8');

  for (const rule of BANNED) {
    if (rule.re.test(html)) fail(`${rel}: 含 ${rule.msg}`);
  }

  const refRe = /(?:src|href)="([^"]+)"/g;
  let match;
  while ((match = refRe.exec(html))) {
    const ref = match[1].trim();
    if (!ref || EXTERNAL.test(ref)) continue;
    const clean = ref.split('#')[0].split('?')[0];
    if (!clean) continue;
    const target = clean.startsWith('/')
      ? join(distDir, clean.slice(1))
      : resolve(dirname(file), clean);
    if (!existsSync(target)) fail(`${rel}: 本地引用不存在 → ${ref}`);
  }

  const name = basename(rel);
  if (name.startsWith('m-')) {
    const desktop = `${pageDirOf(rel)}${name.slice(2)}`;
    if (!pages.includes(desktop)) warn(`移动页 ${rel} 缺少同目录桌面页 ${desktop}`);
  }

  if (rel.startsWith('en/') && !rel.startsWith('en/m-')) {
    const zh = rel.slice(3);
    if (!pages.includes(zh)) warn(`英文页 ${rel} 缺少中文对应页 ${zh}`);
  }
}

// 5. sitemap.xml（含 hreflang；读取 brand.json 的 siteUrl）
let siteUrl = '';
try {
  const brand = JSON.parse(readFileSync(join(root, 'brand.json'), 'utf8'));
  siteUrl = String(brand.siteUrl || '').replace(/\/$/, '');
} catch {
  // 无 brand.json 时跳过 sitemap
}

if (siteUrl) {
  const urls = [];
  const alternates = (zh, en) => {
    const lines = [`    <xhtml:link rel="alternate" hreflang="zh-CN" href="${zh}"/>`];
    if (en) lines.push(`    <xhtml:link rel="alternate" hreflang="en" href="${en}"/>`);
    lines.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${zh}"/>`);
    return lines.join('\n');
  };

  for (const rel of pages) {
    const name = basename(rel);
    if (rel.startsWith('en/') || name.startsWith('m-') || name === '404.html') continue;
    const zhUrl = `${siteUrl}/${rel}`;
    const enRel = `en/${rel}`;
    const hasEn = pages.includes(enRel);
    const enUrl = hasEn ? `${siteUrl}/${enRel}` : '';
    urls.push(`  <url>\n    <loc>${zhUrl}</loc>\n${alternates(zhUrl, enUrl)}\n  </url>`);
    if (hasEn) {
      urls.push(`  <url>\n    <loc>${enUrl}</loc>\n${alternates(zhUrl, enUrl)}\n  </url>`);
    }
  }

  writeFileSync(
    join(distDir, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`
  );
}

// 6. 汇总
const assetCount = existsSync(join(distDir, 'assets')) ? countFiles(join(distDir, 'assets')) : 0;
const enCount = pages.filter((p) => p.startsWith('en/')).length;
const mobileCount = pages.filter((p) => basename(p).startsWith('m-')).length;
console.log(`✔ 页面 ${pages.length} 个（中文 ${pages.length - enCount} / 英文 ${enCount}，移动 ${mobileCount}），资源 ${assetCount} 个 → dist/`);
if (siteUrl) console.log(`✔ sitemap.xml 已生成（${siteUrl}）`);
for (const w of warnings) console.warn(`⚠ ${w}`);
for (const e of errors) console.error(`✘ ${e}`);

if (errors.length) {
  console.error(`构建失败：${errors.length} 个错误`);
  process.exit(1);
}

console.log('静态站校验通过');
