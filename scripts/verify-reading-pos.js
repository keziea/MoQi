const { app } = require('electron');
const path = require('path'); const fs = require('fs'); const os = require('os');
const ROOT = path.join(__dirname, '..');
const CONTAINER = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-pos-'));
const SAMPLE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-pos-books-'));
const SAMPLE_DIR = path.join(SAMPLE_ROOT, '墨栖书库'); fs.mkdirSync(SAMPLE_DIR, { recursive: true });
// 自生成两本定位验证用书：普通段落书 + 跨页长段落书（不依赖仓库里的临时文件）
{
  const paras = [];
  for (let c = 1; c <= 12; c++) {
    paras.push(`第${c}章 第${c}段旅程`, '');
    for (let p = 1; p <= 8; p++) {
      paras.push(`【C${c}P${p}】山里的风从窗缝里进来，带着松针和湿土的气味。他坐在灯下，把今天走的路又数了一遍，觉得每一条都比昨天更长一点。远处有人敲钟，声音被雨泡软了，落在屋檐上，像一句没说完的话。他想起很多年前也是这样的夜晚，灯芯很短，窗纸很薄，屋里的人说话都很轻。第${c}章第${p}段写到这里。`);
      paras.push('');
    }
  }
  fs.writeFileSync(path.join(SAMPLE_DIR, 'position-book.txt'), paras.join('\n'), 'utf8');
  const longParas = [];
  const sentence = '夜色从山脊上慢慢压下来，村口的石板路被雨水洗得发亮，檐下的灯笼在风里轻轻摇晃，照出墙上斑驳的影子。';
  for (let c = 1; c <= 3; c++) {
    longParas.push(`第${c}章 长夜`, '');
    for (let p = 1; p <= 2; p++) {
      let t = `【L${c}P${p}】`;
      while (t.length < 1800) t += sentence;
      longParas.push(t, '');
    }
  }
  fs.writeFileSync(path.join(SAMPLE_DIR, 'long-para.txt'), longParas.join('\n'), 'utf8');
}
app.setAppPath(ROOT);
app.setPath('appData', CONTAINER);
app.setPath('userData', path.join(CONTAINER, 'runtime'));
app.setPath('documents', SAMPLE_ROOT);
require(path.join(ROOT, 'dist-electron/electron/main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(ok, label, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail ? ' :: ' + detail : ''));
  if (!ok) failures++;
}
const js = (win, code) => win.webContents.executeJavaScript(code);

async function bookIdOf(win, titlePart) {
  const list = await js(win, `window.moqi.library.list()`);
  return list.find((b) => b.title.includes(titlePart)).id;
}
async function waitReady(win) {
  for (let i = 0; i < 80; i++) {
    const st = await js(win, `(() => ({ ready: !!document.querySelector('.reader-page-clip.is-ready') || !!document.querySelector('.reader-scroll'), total: document.querySelector('.reader-page-total')?.textContent || '' }))()`);
    if (st.ready && !st.total.includes('约')) return true;
    await wait(150);
  }
  return false;
}
async function openBook(win, titlePart) {
  await win.reload();
  await wait(2200);
  await js(win, `(() => { const items = document.querySelectorAll('.ws-nav-item'); if (items[1]) items[1].click(); return true; })()`);
  await wait(700);
  const clicked = await js(win, `(() => { const el = Array.from(document.querySelectorAll('.book-card-main')).find((e) => (e.textContent || '').includes(${JSON.stringify(titlePart)})); if (el) { el.click(); return true; } return false; })()`);
  await wait(1100);
  const read = await js(win, `(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => { const t=(x.textContent||'').replace(/\\s+/g,''); return t === '阅读' || t === '继续阅读'; }); if (b) { b.click(); return true; } return false; })()`);
  const ok = await waitReady(win);
  await wait(500);
  return { clicked, read, ok };
}
async function snapshot(win, bookId) {
  return js(win, `(async () => {
    const prog = await window.moqi.progress.get(${JSON.stringify(bookId)});
    const clip = document.querySelector('.reader-page-clip');
    const cr = clip ? clip.getBoundingClientRect() : null;
    const marked = document.querySelector('.reader-page-clip .blk.marked');
    const markedVisible = !!(marked && cr && (() => { const r = marked.getBoundingClientRect(); return r.bottom > cr.top + 4 && r.top < cr.bottom - 4 && r.right > cr.left + 4 && r.left < cr.right - 4; })());
    const visibleParas = clip ? Array.from(clip.querySelectorAll('.blk-p')).filter((el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= cr.top - 2 && r.bottom <= cr.bottom + 2 && r.left >= cr.left - 2 && r.right <= cr.right + 2; }).map((el) => el.id) : [];
    return {
      prog,
      pageNum: document.querySelector('.reader-page-num')?.textContent || '',
      pageTotal: document.querySelector('.reader-page-total')?.textContent || '',
      markedId: marked?.id || null,
      markedVisible,
      markChip: !!document.querySelector('.reader-mark-chip'),
      visibleParas,
      nodes: clip ? clip.querySelectorAll('.blk').length : 0,
    };
  })()`);
}
async function pressRight(win, times) {
  for (let i = 0; i < times; i++) {
    await js(win, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); 1`);
    await wait(260);
  }
  await wait(350);
}

app.on('browser-window-created', (_e, win) => {
  (async () => {
    win.setSize(1400, 900); win.showInactive();
    await new Promise((res) => { if (win.webContents.isLoading()) win.webContents.once('did-finish-load', res); else res(); });
    for (let i = 0; i < 30; i++) { await wait(500); const n = await js(win, `window.moqi.library.list().then(b=>b.length)`); if (n >= 2) break; }

    // ───── Test A: 点击段落标记 → 未翻页重开 → 后翻重开 ─────
    const titleA = 'position-book';
    const idA = await bookIdOf(win, titleA);
    let r = await openBook(win, titleA);
    check(r.ok, 'A1 打开 position-book');
    let s0 = await snapshot(win, idA);
    check(s0.visibleParas.length > 0, 'A2 当前页有可见段落', JSON.stringify(s0.visibleParas));
    // 点当前页第 2 个可见段落
    const pick = s0.visibleParas[Math.min(1, s0.visibleParas.length - 1)];
    await js(win, `document.getElementById(${JSON.stringify(pick)})?.click(); 1`);
    await wait(400);
    let s1 = await snapshot(win, idA);
    check(s1.prog.mark?.blockId === pick, 'A3 点击段落生成标记', `mark=${s1.prog.mark?.blockId} pick=${pick}`);
    check(s1.markedId === pick && s1.markedVisible, 'A4 被点段落明显高亮且可见', `marked=${s1.markedId} visible=${s1.markedVisible}`);
    check(s1.prog.blockId === s0.prog.blockId && (s1.prog.offset || 0) === (s0.prog.offset || 0) && s1.pageNum === s0.pageNum, 'A5 点击不改当前阅读位置', `before=${s0.prog.blockId}@${s0.prog.offset} after=${s1.prog.blockId}@${s1.prog.offset}`);
    // 重开（未翻页）
    r = await openBook(win, titleA);
    let s2 = await snapshot(win, idA);
    check(r.ok && s2.pageNum === s1.pageNum, 'A6 未翻页重开：仍在同一页', `before=${s1.pageNum} after=${s2.pageNum}`);
    check(s2.prog.mark?.blockId === pick && s2.markedId === pick && s2.markedVisible, 'A7 未翻页重开：标记段高亮可见', `marked=${s2.markedId} visible=${s2.markedVisible}`);
    // 往后翻 2 页
    await pressRight(win, 2);
    let s3 = await snapshot(win, idA);
    check(Number(s3.pageNum) === Number(s2.pageNum) + 2, 'A8 往后翻 2 页生效', `page=${s3.pageNum}`);
    check(s3.prog.mark?.blockId === pick, 'A9 翻页后标记不变', `mark=${s3.prog.mark?.blockId}`);
    check(s3.markChip, 'A10 翻页后底栏出现「回到那里」');
    // 重开（已翻页）
    r = await openBook(win, titleA);
    let s4 = await snapshot(win, idA);
    check(r.ok && s4.pageNum === s3.pageNum, 'A11 翻页后重开：从后头那一页开始', `before=${s3.pageNum} after=${s4.pageNum}`);
    check(s4.prog.blockId === s3.prog.blockId && (s4.prog.offset || 0) === (s3.prog.offset || 0), 'A12 翻页后重开：锚点字符一致', `before=${s3.prog.blockId}@${s3.prog.offset} after=${s4.prog.blockId}@${s4.prog.offset}`);
    // 点回到标记
    await js(win, `document.querySelector('.reader-mark-chip')?.click(); 1`);
    await wait(600);
    let s5 = await snapshot(win, idA);
    check(s5.pageNum === s1.pageNum || s5.markedVisible, 'A13 回到标记跳到标记页', `page=${s5.pageNum} marked=${s5.markedId} visible=${s5.markedVisible}`);

    // ───── Test B: 跨页长段落 offset 精确恢复 ─────
    const titleB = 'long-para';
    const idB = await bookIdOf(win, titleB);
    r = await openBook(win, titleB);
    check(r.ok, 'B1 打开 long-para');
    let found = null;
    for (let i = 0; i < 10; i++) {
      const s = await snapshot(win, idB);
      if ((s.prog.offset || 0) > 0) { found = { pageNum: s.pageNum, blockId: s.prog.blockId, offset: s.prog.offset }; break; }
      await pressRight(win, 1);
    }
    check(!!found, 'B2 找到页顶位于段落中间的页（offset > 0）', JSON.stringify(found));
    if (found) {
      r = await openBook(win, titleB);
      const s = await snapshot(win, idB);
      check(r.ok && s.pageNum === found.pageNum, 'B3 长段落跨页重开：回到同一页', `before=${found.pageNum} after=${s.pageNum}`);
      check(s.prog.blockId === found.blockId && s.prog.offset === found.offset, 'B4 长段落跨页重开：同一段同一字符偏移', `before=${found.blockId}@${found.offset} after=${s.prog.blockId}@${s.prog.offset}`);
    }

    console.log(failures ? `RESULT: ${failures} FAILED` : 'RESULT: ALL PASS');
    app.exit(failures ? 1 : 0);
  })().catch((e) => { console.error('ERR', e); app.exit(2); });
});
setTimeout(() => { console.error('TIMEOUT'); app.exit(3); }, 120000);
