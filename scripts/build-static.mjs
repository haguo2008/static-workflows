#!/usr/bin/env node
/**
 * 静态站产物组装与校验（零依赖，Node 18+）。
 *
 * 中央版：由 static-workflows 的 pages.yml 在客户端仓库根目录执行。
 * 与模板仓库 tools/build-static.mjs 保持同步（升级时两处一起改并打新 tag）。
 *
 * 输入：
 *   src/pages/*.html  桌面页（m-*.html 为移动页）
 *   src/assets/**     资源（原样复制到 dist/assets/）
 *   src/robots.txt    robots（可选）
 *   CNAME             自定义域名（可选，仓库根目录）
 *
 * 输出：dist/（每次全量重建）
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
import { dirname, join, resolve } from 'node:path';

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

if (!existsSync(pagesDir)) {
  console.error('✘ 缺少 src/pages 目录，无法构建');
  process.exit(1);
}

// 1. 全量重建 dist
rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

// 2. 复制页面
const pages = readdirSync(pagesDir).filter((f) => f.endsWith('.html')).sort();
for (const page of pages) {
  cpSync(join(pagesDir, page), join(distDir, page));
}

// 3. 复制资源
if (existsSync(assetsDir)) {
  cpSync(assetsDir, join(distDir, 'assets'), { recursive: true });
}

// 4. 固定文件
writeFileSync(join(distDir, '.nojekyll'), '');
if (existsSync(join(srcDir, 'robots.txt'))) {
  cpSync(join(srcDir, 'robots.txt'), join(distDir, 'robots.txt'));
}
if (existsSync(join(root, 'CNAME'))) {
  cpSync(join(root, 'CNAME'), join(distDir, 'CNAME'));
}

// 5. 必备页面
for (const required of ['index.html', '404.html']) {
  if (!existsSync(join(distDir, required))) {
    fail(`缺少必备页面 dist/${required}（请在 src/pages/ 下提供）`);
  }
}

// 6. 规则检查 + 本地引用存在性
const BANNED = [
  { re: /file:\/\//i, msg: 'file:// 协议' },
  { re: /dummyimage\.com/i, msg: 'dummyimage 占位图' },
  { re: /href="#"(\s|>)/i, msg: 'href="#" 空链接' },
  { re: /["'(][A-Za-z]:\\/, msg: 'Windows 绝对路径' },
];
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

for (const page of pages) {
  const file = join(distDir, page);
  const html = readFileSync(file, 'utf8');

  for (const rule of BANNED) {
    if (rule.re.test(html)) fail(`${page}: 含 ${rule.msg}`);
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
    if (!existsSync(target)) fail(`${page}: 本地引用不存在 → ${ref}`);
  }

  if (page.startsWith('m-')) {
    const desktop = page.slice(2);
    if (!existsSync(join(pagesDir, desktop))) {
      warn(`移动页 ${page} 缺少同名桌面页 ${desktop}`);
    }
  }
}

// 7. 汇总
const assetCount = existsSync(join(distDir, 'assets')) ? countFiles(join(distDir, 'assets')) : 0;
console.log(`✔ 页面 ${pages.length} 个，资源 ${assetCount} 个 → dist/`);
for (const w of warnings) console.warn(`⚠ ${w}`);
for (const e of errors) console.error(`✘ ${e}`);

if (errors.length) {
  console.error(`构建失败：${errors.length} 个错误`);
  process.exit(1);
}

console.log('静态站校验通过');
