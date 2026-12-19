/**
 * 发布 Gitee 发行版并上传安装包 + 离线翻译包分片。
 *
 * 用法：
 *   GITEE_TOKEN=xxx node scripts/publish-gitee.js
 *   GITEE_TOKEN=xxx node scripts/publish-gitee.js --clean-old [--keep-old=2]
 *   GITEE_TOKEN=xxx node scripts/publish-gitee.js --clean-old --keep-old=0   # 清理全部旧附件（约 1GB 配额时用）
 *
 * 令牌：优先读环境变量 GITEE_TOKEN；没有时从本机 git 凭据（gitee.com）读取。
 * 前置：release/Moqi-<版本>-Setup.exe 与 -portable.7z 已就位；
 *       若 release/translate-pack/manifest.json 存在（scripts/build-translate-pack.js 生成），
 *       其中的 .gzpart 分片也会一并作为发行版附件上传（软件内自动下载离线翻译包用）；
 *        docs/releases/v<版本>.md 已写好；代码与 README 已推送到 main。
 *
 * --clean-old：Gitee 发行版附件总容量 1GB、单附件 100MB。上传前先删除「非当前版本、
 *              且不是最新 keep-old 个旧版本」的 .exe / .7z / .gzpart 附件（默认保留最近 2 个
 *              旧版；带离线翻译包的版本请用 --keep-old=0），保留 tag、源码包与 Release 说明，不动 GitHub。
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { execFileSync } = require('node:child_process');
const { URLSearchParams } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const OWNER = 'azs_A';
const REPO = 'MoQi';
const HOST = 'gitee.com';
const BASE = `/api/v5/repos/${OWNER}/${REPO}`;

const { version } = require(path.join(ROOT, 'package.json'));
const TAG = `v${version}`;
const BODY = fs.readFileSync(path.join(ROOT, 'docs', 'releases', `${TAG}.md`), 'utf8');
const ASSETS = [
  path.join(ROOT, 'release', `Moqi-${version}-Setup.exe`),
  path.join(ROOT, 'release', `Moqi-${version}-portable.7z`),
];
// 离线翻译包分片（可选）：存在 manifest.json 就一起上传
const PACK_DIR = path.join(ROOT, 'release', 'translate-pack');
const PACK_MANIFEST = path.join(PACK_DIR, 'manifest.json');
if (fs.existsSync(PACK_MANIFEST)) {
  const manifest = JSON.parse(fs.readFileSync(PACK_MANIFEST, 'utf8'));
  for (const a of manifest.assets || []) ASSETS.push(path.join(PACK_DIR, a.asset));
}

const args = process.argv.slice(2);
const cleanOld = args.includes('--clean-old');
const keepArg = args.find((a) => a.startsWith('--keep-old='));
const keepOld = Math.max(0, Number(keepArg ? keepArg.split('=')[1] : 2) || 0);

function readToken() {
  if (process.env.GITEE_TOKEN) return process.env.GITEE_TOKEN.trim();
  try {
    const out = execFileSync('git', ['credential', 'fill'], {
      cwd: ROOT,
      input: `protocol=https\nhost=${HOST}\n\n`,
      stdio: ['pipe', 'pipe', 'ignore'],
    }).toString();
    const token = (out.match(/^password=(.*)$/m) || [])[1] || '';
    if (token) return token.trim();
  } catch {
    /* 没有本机凭据 */
  }
  return '';
}

const TOKEN = readToken();
if (!TOKEN) {
  console.error('缺少 Gitee 令牌：请设置 GITEE_TOKEN，或先用 git 凭据登录 gitee.com');
  process.exit(1);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 统一请求：令牌只放 Authorization 头，不拼进 URL、不写进错误信息。 */
function request(method, apiPath, { body = null, contentType = null, timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: HOST,
        path: `${BASE}${apiPath}`,
        method,
        timeout,
        headers: {
          'User-Agent': 'moqi-release',
          Authorization: `token ${TOKEN}`,
          ...(body ? { 'Content-Type': contentType || 'application/octet-stream', 'Content-Length': body.length } : {}),
        },
      },
      (res) => {
        let buf = '';
        res.on('data', (d) => (buf += d));
        res.on('end', () => {
          let json = null;
          try {
            json = buf ? JSON.parse(buf) : null;
          } catch {
            /* 非 JSON（如 204 空响应） */
          }
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
          else {
            let detail = buf.slice(0, 400);
            try {
              const j = JSON.parse(buf);
              detail = j.message || j.error || detail;
            } catch {
              /* 保留原文 */
            }
            const err = new Error(`${method} ${apiPath} -> HTTP ${res.statusCode} ${detail}`);
            err.status = res.statusCode;
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`${method} ${apiPath} -> 请求超时（${Math.round(timeout / 1000)}s）`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function form(obj) {
  return Buffer.from(new URLSearchParams(obj).toString());
}

function multipart(file) {
  const boundary = `----moqi${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const name = path.basename(file);
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { boundary, body: Buffer.concat([head, fs.readFileSync(file), tail]) };
}

async function listReleases() {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const items = await request('GET', `/releases?per_page=100&page=${page}`);
    if (!Array.isArray(items) || items.length === 0) break;
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
}

async function listAttachments(releaseId) {
  const items = await request('GET', `/releases/${releaseId}/attach_files?per_page=100`);
  return Array.isArray(items) ? items : [];
}

/** 删除较老版本的安装包附件，给新版本腾出 Gitee 附件配额。 */
async function cleanOldAttachments() {
  const releases = await listReleases();
  const others = releases
    .filter((r) => r.tag_name !== TAG)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const kept = others.slice(0, keepOld);
  const targets = others.slice(keepOld);
  console.log(`\n▸ 清理旧附件：保留最近 ${kept.length} 个旧版（${kept.map((r) => r.tag_name).join('、') || '无'}），清理 ${targets.length} 个更老版本`);
  let freed = 0;
  let removed = 0;
  for (const rel of targets) {
    const assets = await listAttachments(rel.id);
    const binaries = assets.filter((a) => /\.(exe|7z|gzpart)$/i.test(String(a.name || a.filename || '')));
    if (!binaries.length) continue;
    for (const asset of binaries) {
      const name = String(asset.name || asset.filename || '');
      if (asset.id === undefined || asset.id === null) throw new Error(`附件缺少 id，无法删除：${rel.tag_name} / ${name}`);
      await request('DELETE', `/releases/${rel.id}/attach_files/${asset.id}`, { timeout: 60000 });
      freed += Number(asset.size) || 0;
      removed++;
      console.log(`  已删除 ${rel.tag_name} / ${name}${asset.size ? `（${(asset.size / 1048576).toFixed(1)} MB）` : ''}`);
      await delay(700); // Gitee 对连续删除有限流
    }
  }
  console.log(`  共删除 ${removed} 个旧附件，释放约 ${(freed / 1048576).toFixed(1)} MB\n`);
}

async function ensureRelease() {
  let release = null;
  try {
    const found = await request('GET', `/releases/tags/${encodeURIComponent(TAG)}`);
    // 注意：Gitee 在 tag 没有发行版时可能返回 200 + null，而不是 404
    if (found && found.id) release = found;
  } catch (err) {
    if (err.status !== 404) throw err;
  }

  if (release) {
    console.log(`  已存在发行版 #${release.id}，将复用并补传附件`);
    try {
      const patched = await request('PATCH', `/releases/${release.id}`, {
        body: form({ tag_name: TAG, name: `墨栖 ${TAG}`, body: BODY, prerelease: 'false' }),
        contentType: 'application/x-www-form-urlencoded',
      });
      if (patched && patched.id) release = patched;
      console.log('  已同步发行版说明');
    } catch (err) {
      console.log(`  （说明同步失败，继续上传附件：${err.message}）`);
    }
    return release;
  }

  const created = await request('POST', '/releases', {
    body: form({
      tag_name: TAG,
      name: `墨栖 ${TAG}`,
      body: BODY,
      target_commitish: 'main',
      prerelease: 'false',
    }),
    contentType: 'application/x-www-form-urlencoded',
  });
  if (!created || !created.id) throw new Error('创建发行版成功但未返回发行版 id，请到 Gitee 网页确认');
  console.log(`  已创建发行版 #${created.id}（tag ${TAG}）`);
  return created;
}

/** curl 兜底上传：Node 的 https 传大附件偶发「SSL bad record mac」，改用系统 curl 限速稳传 */
function attachViaCurl(releaseId, file) {
  const url = `https://${HOST}${BASE}/releases/${releaseId}/attach_files`;
  const out = execFileSync(
    'curl.exe',
    [
      '--noproxy', '*',
      '--http1.1',
      '--tlsv1.2',
      '--silent',
      '--show-error',
      '--fail',
      '-H', `Authorization: token ${TOKEN}`,
      '-H', 'Expect:',
      '--limit-rate', '400K',
      '--max-time', '3600',
      '-F', `file=@${file}`,
      url,
    ],
    { encoding: 'utf8', timeout: 3600 * 1000, maxBuffer: 16 * 1024 * 1024 }
  );
  let json = null;
  try {
    json = out ? JSON.parse(out) : null;
  } catch {
    /* 非 JSON 响应 */
  }
  return json;
}

async function attachAll(release) {
  const existing = new Map((await listAttachments(release.id)).map((a) => [String(a.name || a.filename || ''), a]));
  const totalMb = ASSETS.reduce((s, f) => s + fs.statSync(f).size, 0) / 1048576;
  console.log(`  待上传附件 ${ASSETS.length} 个，合计 ${totalMb.toFixed(1)} MB（Gitee 单附件上限 100MB、仓库附件总容量 1GB）`);
  for (const file of ASSETS) {
    const name = path.basename(file);
    if (existing.has(name)) {
      console.log(`  跳过（已存在同名附件）：${name}`);
      continue;
    }
    const bytes = fs.statSync(file).size;
    const mb = (bytes / 1048576).toFixed(1);
    if (bytes > 100 * 1024 * 1024) throw new Error(`附件超过 Gitee 100MB 单文件上限：${name}（${mb} MB）`);
    console.log(`  上传 ${name}（${mb} MB）…`);
    let done = false;
    let lastErr = null;
    for (let attempt = 1; attempt <= 2 && !done; attempt++) {
      try {
        const { boundary, body } = multipart(file);
        await request('POST', `/releases/${release.id}/attach_files`, {
          body,
          contentType: `multipart/form-data; boundary=${boundary}`,
          timeout: 15 * 60 * 1000,
        });
        done = true;
      } catch (err) {
        lastErr = err;
        if (err.status && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) break;
        console.log(`  Node 上传失败（${String(err.message).slice(0, 90)}），${attempt === 1 ? '改用 curl 限速兜底…' : '放弃'}`);
        await delay(1500);
      }
      if (!done) {
        try {
          attachViaCurl(release.id, file);
          done = true;
        } catch (err) {
          lastErr = err;
          console.log(`  curl 兜底失败：${String(err.message).slice(0, 120)}`);
          await delay(3000);
        }
      }
    }
    if (!done) throw lastErr || new Error(`上传失败：${name}`);
    // 确认附件真的在发行版里（防止接口返回成功但没挂上）
    const now = await listAttachments(release.id);
    if (!now.some((a) => String(a.name || a.filename || '') === name)) throw new Error(`上传后未在发行版附件列表中找到：${name}`);
    console.log(`  上传成功 ${name}`);
  }
}

(async () => {
  console.log(`\n▸ 发布 Gitee 发行版 ${TAG}`);

  for (const file of ASSETS) {
    if (!fs.existsSync(file)) throw new Error(`缺少发布包：${file}`);
  }

  if (cleanOld) await cleanOldAttachments();

  const release = await ensureRelease();
  try {
    await attachAll(release);
  } catch (err) {
    if (!cleanOld && /quota|容量|空间|limit|403/i.test(err.message)) {
      throw new Error(`${err.message}\n提示：Gitee 附件配额可能已满，确认后可用 --clean-old 清理较老版本的安装包附件再上传。`);
    }
    throw err;
  }

  const finalAssets = await listAttachments(release.id);
  console.log(`\n  最终状态：prerelease=${release.prerelease}`);
  for (const asset of finalAssets) {
    const name = String(asset.name || asset.filename || '');
    console.log(`  - ${name}${asset.size ? `  ${(asset.size / 1048576).toFixed(1)} MB` : ''}`);
  }
  for (const a of finalAssets) {
    const name = String(a.name || a.filename || '');
    if (/\.(exe|7z)$/i.test(name)) {
      console.log(`  下载：https://${HOST}/${OWNER}/${REPO}/releases/download/${TAG}/${encodeURIComponent(name)}`);
    }
  }
  console.log(`  页面：https://${HOST}/${OWNER}/${REPO}/releases/tag/${TAG}\n`);
})().catch((err) => {
  console.error('\n发布失败：', err.message);
  process.exit(1);
});
