#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

// ============ 配置 ============
const OUTPUT_FILE = 'collected-files.txt';
const ROOT_DIR = process.cwd();
const MAX_FILE_SIZE = 1024 * 1024; // 单文件 1MB 上限，超过跳过（防止读取超大文件卡死）

// 始终跳过的目录
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.cache',
  'bin', 'obj', '.vs', '.idea', 'docs' // 常见的编译/IDE缓存目录
]);

// 始终跳过的文件名（按 basename 精确匹配）
const SKIP_FILES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'collected-files.txt',
]);

// 排除常见的二进制/媒体文件扩展名（避免读成乱码导致输出文件爆掉或不可读）
// 如果你连图片、压缩包等也想强行当文本读，清空这个 Set 即可
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.pdf',
  '.zip', '.tar', '.gz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.pdb', '.class', '.pyc',
  '.mp3', '.mp4', '.wav', '.avi', '.mov', '.woff', '.woff2', '.ttf', '.eot'
]);

// ============ .gitignore 解析 ============

/**
 * 把一行 .gitignore 规则转成 { regex, negate }
 */
function parseGitignoreLine(rawLine) {
  let line = rawLine.replace(/(?<!\\)\s+$/, '');
  if (!line || line.startsWith('#')) return null;

  let negate = false;
  if (line.startsWith('!')) {
    negate = true;
    line = line.slice(1);
  }
  if (line.startsWith('\\#') || line.startsWith('\\!')) line = line.slice(1);

  let dirOnly = false;
  if (line.endsWith('/')) {
    dirOnly = true;
    line = line.slice(0, -1);
  }
  if (!line) return null;

  const anchored = line.includes('/');
  const regexStr = globToRegex(line, anchored);
  return {
    regex: new RegExp(regexStr),
    negate,
    dirOnly,
    source: rawLine,
  };
}

function globToRegex(glob, anchored) {
  let out = '';
  let i = 0;
  const n = glob.length;

  while (i < n) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const prevIsSlash = i === 0 || glob[i - 1] === '/';
        const nextIsSlash = glob[i + 2] === '/';
        if (prevIsSlash && nextIsSlash) {
          out += '(?:.*/)?';
          i += 3;
          continue;
        } else {
          out += '.*';
          i += 2;
          continue;
        }
      }
      out += '[^/]*';
      i++;
      continue;
    }

    if (c === '?') {
      out += '[^/]';
      i++;
      continue;
    }

    if (c === '[') {
      let j = i + 1;
      if (glob[j] === '!' || glob[j] === '^') j++;
      if (glob[j] === ']') j++;
      while (j < n && glob[j] !== ']') j++;
      if (j >= n) {
        out += '\\[';
        i++;
        continue;
      }
      let cls = glob.slice(i + 1, j);
      if (cls.startsWith('!')) cls = '^' + cls.slice(1);
      out += '[' + cls.replace(/\\/g, '\\\\') + ']';
      i = j + 1;
      continue;
    }

    out += escapeRegexChar(c);
    i++;
  }

  if (anchored) {
    return '^' + out + '$';
  }
  return '(?:^|/)' + out + '$';
}

function escapeRegexChar(c) {
  return /[.+^${}()|[\]\\]/.test(c) ? '\\' + c : c;
}

// ============ 匹配判断 ============

function isIgnored(rules, relPath, isDir) {
  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) continue;
    if (rule.regex.test(relPath)) {
      ignored = !rule.negate;
    }
  }
  return ignored;
}

function loadGitignoreRules() {
  const gitignorePath = path.join(ROOT_DIR, '.gitignore');
  if (!fs.existsSync(gitignorePath)) return [];
  const lines = fs.readFileSync(gitignorePath, 'utf8').split(/\r?\n/);
  const rules = [];
  for (const line of lines) {
    const r = parseGitignoreLine(line);
    if (r) rules.push(r);
  }
  return rules;
}

// ============ 文件遍历 ============

function walk(dir, rules, results) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    console.warn(`无法读取目录: ${dir} (${e.message})`);
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(ROOT_DIR, fullPath).split(path.sep).join('/');

    // 1. 目录过滤
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (isIgnored(rules, relPath, true)) continue;
      walk(fullPath, rules, results);
      continue;
    }

    // 2. 文件过滤
    if (!entry.isFile()) continue;
    if (isIgnored(rules, relPath, false)) continue;
    
    // 跳过自定义排除的文件名
    if (SKIP_FILES.has(entry.name)) continue;
    
    // 跳过二进制文件（防乱码）
    const ext = path.extname(entry.name).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) continue;

    // 跳过输出文件自身
    if (relPath === OUTPUT_FILE) continue;

    // 3. 文件大小限制
    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }
    if (stat.size > MAX_FILE_SIZE) {
      console.warn(`跳过大文件: ${relPath} (${(stat.size / 1024).toFixed(1)} KB)`);
      continue;
    }

    // 4. 读取并收集
    try {
      const content = fs.readFileSync(fullPath, 'utf8');
      results.push({ relPath, content });
    } catch (e) {
      console.warn(`跳过无法读取的文件: ${relPath} (${e.message})`);
    }
  }
}

// ============ 主流程 ============

function main() {
  const rules = loadGitignoreRules();
  const results = [];
  walk(ROOT_DIR, rules, results);

  const out = [];
  out.push('# 项目文件汇总');
  out.push(`# 生成时间: ${new Date().toISOString()}`);
  out.push(`# 根目录: ${ROOT_DIR}`);
  out.push(`# gitignore 规则数: ${rules.length}`);
  out.push(`# 文件总数: ${results.length}`);
  out.push('');

  for (const { relPath, content } of results) {
    out.push('='.repeat(80));
    out.push(`FILE: ${relPath}`);
    out.push('='.repeat(80));
    out.push(content);
    if (!content.endsWith('\n')) out.push('');
    out.push('');
  }

  fs.writeFileSync(path.join(ROOT_DIR, OUTPUT_FILE), out.join('\n'), 'utf8');
  console.log(`✅ 已收集 ${results.length} 个文件 → ${OUTPUT_FILE}`);
}

main();