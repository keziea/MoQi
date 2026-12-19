/**
 * 阅读位置、段落标记与操作坞回归（Electron 端到端）。
 *
 * 运行：node scripts/run-electron-script.js scripts/verify-reading-pos.js
 * 覆盖：
 *   A 分页：点段落只开坞不自动标记 → 读到这 / 取消标记可反复切换 → 未翻页重开高亮可见
 *           → 翻页后重开从后头那页开始 → 底部「回到那里」跳回 → 点别的段落不抢标记
 *   B 跨页长段落：blockId + offset 精确恢复
 *   C Ctrl+B：章标题页也能标记第一段；操作坞开着时只作用于坞里的段落
 *   D 滚动模式：操作坞同样可标记 / 取消 / 重新标记
 */
const { app } = require('electron');
const path = require('path'); const fs = require('fs'); const os = require('os');
const ROOT = path.join(__dirname, '..');
const CONTAINER = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-pos-'));
const SAMPLE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-pos-books-'));
const SAMPLE_DIR = path.join(SAMPLE_ROOT, '墨栖书库'); fs.mkdirSync(SAMPLE_DIR, { recursive: true });

// 自生成三本验证用书：普通段落书 / 跨页长段落书 / 章首快捷键书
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

  const keyParas = [];
  for (let c = 1; c <= 2; c++) {
    keyParas.push(`第${c}章 快捷键`, '');
    for (let p = 1; p <= 6; p++) {
      keyParas.push(`【K${c}P${p}】窗外的雨下了一夜，屋檐下的水线一根一根落进石槽里。他把书翻到上次折角的那一页，又把灯芯拨亮了一点，继续往下读。第${c}章第${p}段。`, '');
    }
  }
  fs.writeFileSync(path.join(SAMPLE_DIR, 'key-book.txt'), keyParas.join('\n'), 'utf8');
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
  await js(win, `(() => { const el = Array.from(document.querySelectorAll('.book-card-main')).find((e) => (e.textContent || '').includes(${JSON.stringify(titlePart)})); if (el) { el.click(); return true; } return false; })()`);
  await wait(1100);
  await js(win, `(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => { const t=(x.textContent||'').replace(/\\s+/g,''); return t === '阅读' || t === '继续阅读'; }); if (b) { b.click(); return true; } return false; })()`);
  const ok = await waitReady(win);
  await wait(500);
  return { ok };
}
async function snapshot(win, bookId) {
  return js(win, `(async () => {
    const prog = await window.moqi.progress.get(${JSON.stringify(bookId)});
    const clip = document.querySelector('.reader-page-clip');
    const sc = document.querySelector('.reader-scroll');
    const cr = clip ? clip.getBoundingClientRect() : (sc ? sc.getBoundingClientRect() : null);
    const scope = clip || sc;
    const marked = scope ? scope.querySelector('.blk.marked') : null;
    const markedVisible = !!(marked && cr && (() => { const r = marked.getBoundingClientRect(); return r.bottom > cr.top + 4 && r.top < cr.bottom - 4 && r.right > cr.left + 4 && r.left < cr.right - 4; })());
    const visibleParas = scope ? Array.from(scope.querySelectorAll('.blk-p')).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= cr.top - 2 && r.bottom <= cr.bottom + 2 && r.left >= cr.left - 2 && r.right <= cr.right + 2;
    }).map((el) => el.id) : [];
    const dock = document.querySelector('.para-dock');
    const markBtn = dock ? dock.querySelector('[data-action="mark"]') : null;
    return {
      prog,
      pageNum: document.querySelector('.reader-page-num')?.textContent || '',
      pageTotal: document.querySelector('.reader-page-total')?.textContent || '',
      markedId: marked?.id || null,
      markedVisible,
      markChip: !!document.querySelector('.reader-mark-chip'),
      visibleParas,
      scroll: !!sc,
      dockOpen: !!dock,
      dockHeader: dock?.querySelector('.para-dock-head')?.textContent?.trim() || '',
      markLabel: markBtn?.textContent?.trim() || '',
      markActive: !!markBtn?.hasAttribute('data-active'),
    };
  })()`);
}
const click = (win, sel) => js(win, `document.querySelector(${JSON.stringify(sel)})?.click(); 1`);
const clickMark = (win) => click(win, '.para-dock [data-action="mark"]');
async function pressRight(win, times) {
  for (let i = 0; i < times; i++) {
    await js(win, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); 1`);
    await wait(260);
  }
  await wait(350);
}
async function pressCtrlB(win) {
  await js(win, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true })); 1`);
  await wait(260);
}

app.on('browser-window-created', (_e, win) => {
  (async () => {
    win.setSize(1400, 900); win.showInactive();
    await new Promise((res) => { if (win.webContents.isLoading()) win.webContents.once('did-finish-load', res); else res(); });
    for (let i = 0; i < 30; i++) { await wait(500); const n = await js(win, `window.moqi.library.list().then(b=>b.length)`); if (n >= 3) break; }

    // ═════ Test A：点段落 → 操作坞 → 读到这 / 取消标记 / 重新标记 ═════
    const titleA = 'position-book';
    const idA = await bookIdOf(win, titleA);
    let r = await openBook(win, titleA);
    check(r.ok, 'A1 打开 position-book');
    let s0 = await snapshot(win, idA);
    check(s0.visibleParas.length > 0, 'A2 当前页有可见段落', JSON.stringify(s0.visibleParas));
    const pick = s0.visibleParas[Math.min(1, s0.visibleParas.length - 1)];

    await js(win, `document.getElementById(${JSON.stringify(pick)})?.click(); 1`);
    await wait(400);
    let sD = await snapshot(win, idA);
    check(sD.dockOpen, 'A3 点击段落打开操作坞');
    check(!sD.prog.mark, 'A4 点击段落不会自动标记', JSON.stringify(sD.prog.mark));
    check(sD.dockHeader === '本段' && sD.markLabel === '读到这' && !sD.markActive, 'A5 未标记段落：操作坞显示「本段 / 读到这」', `${sD.dockHeader}|${sD.markLabel}`);
    check(sD.prog.blockId === s0.prog.blockId && (sD.prog.offset || 0) === (s0.prog.offset || 0) && sD.pageNum === s0.pageNum, 'A6 点击段落不改阅读位置', `before=${s0.prog.blockId}@${s0.prog.offset} after=${sD.prog.blockId}@${sD.prog.offset}`);

    await clickMark(win);
    await wait(350);
    let s1 = await snapshot(win, idA);
    check(s1.prog.mark?.blockId === pick, 'A7 点「读到这」生成标记', `mark=${s1.prog.mark?.blockId} pick=${pick}`);
    check(s1.markedId === pick && s1.markedVisible, 'A8 被标记段落明显高亮且可见', `marked=${s1.markedId} visible=${s1.markedVisible}`);
    check(s1.dockOpen && s1.dockHeader === '已标记' && s1.markLabel === '取消标记' && s1.markActive, 'A9 标记后操作坞保持打开并显示「已标记 / 取消标记」', `${s1.dockHeader}|${s1.markLabel}`);
    check(s1.prog.blockId === s0.prog.blockId && (s1.prog.offset || 0) === (s0.prog.offset || 0) && s1.pageNum === s0.pageNum, 'A10 标记不改阅读位置', `after=${s1.prog.blockId}@${s1.prog.offset}`);

    await clickMark(win);
    await wait(300);
    let sC = await snapshot(win, idA);
    check(sC.dockOpen && sC.dockHeader === '本段' && sC.markLabel === '读到这' && !sC.markActive, 'A11 取消标记后操作坞仍显示「本段 / 读到这」', `${sC.dockHeader}|${sC.markLabel}`);
    check(!sC.prog.mark && !sC.markedId, 'A12 取消标记后进度与高亮同时清除', `mark=${JSON.stringify(sC.prog.mark)} marked=${sC.markedId}`);

    await clickMark(win);
    await wait(300);
    let s1b = await snapshot(win, idA);
    check(s1b.prog.mark?.blockId === pick && s1b.markedId === pick && s1b.markedVisible, 'A13 取消后可以再次标记同一段', `mark=${s1b.prog.mark?.blockId}`);

    // 已标记段落：重新打开操作坞 → 显示取消标记，不误取消
    await click(win, '.para-dock-close'); // 关掉操作坞再点已标记段落
    await wait(250);
    await js(win, `document.getElementById(${JSON.stringify(pick)})?.click(); 1`);
    await wait(350);
    let sRe = await snapshot(win, idA);
    check(sRe.prog.mark?.blockId === pick && sRe.dockOpen && sRe.markLabel === '取消标记', 'A14 再次点已标记段落：标记保留，操作坞显示取消标记', `mark=${sRe.prog.mark?.blockId} label=${sRe.markLabel}`);

    // 点另一段：标记不应被抢走
    const other = s0.visibleParas.find((id) => id !== pick);
    if (other) {
      await js(win, `document.getElementById(${JSON.stringify(other)})?.click(); 1`);
      await wait(350);
      let sO = await snapshot(win, idA);
      check(sO.prog.mark?.blockId === pick && sO.markedId === pick && sO.markLabel === '读到这' && sO.dockHeader === '本段', 'A15 点未标记段落只换操作坞，不抢走已有标记', `mark=${sO.prog.mark?.blockId} label=${sO.markLabel}`);
      await clickMark(win);
      await wait(350);
      let sM = await snapshot(win, idA);
      check(sM.prog.mark?.blockId === other && sM.markedId === other && sM.markedVisible, 'A16 在另一段点「读到这」：标记移动且高亮可见', `mark=${sM.prog.mark?.blockId} marked=${sM.markedId}`);
      // 把标记移回 pick，供后续翻页 / 重开验证
      await js(win, `document.getElementById(${JSON.stringify(pick)})?.click(); 1`);
      await wait(300);
      await clickMark(win);
      await wait(300);
    } else {
      check(false, 'A15/A16 当前页需要至少两段可见文本');
    }

    // 未翻页重开
    r = await openBook(win, titleA);
    let s2 = await snapshot(win, idA);
    check(r.ok && s2.pageNum === s1.pageNum, 'A17 未翻页重开：仍在同一页', `before=${s1.pageNum} after=${s2.pageNum}`);
    check(s2.prog.mark?.blockId === pick && s2.markedId === pick && s2.markedVisible, 'A18 未翻页重开：标记段高亮可见', `marked=${s2.markedId} visible=${s2.markedVisible}`);
    check(!s2.dockOpen, 'A19 重开后操作坞默认关闭');

    // 往后翻 2 页
    await pressRight(win, 2);
    let s3 = await snapshot(win, idA);
    check(Number(s3.pageNum) === Number(s2.pageNum) + 2, 'A20 往后翻 2 页生效', `page=${s3.pageNum}`);
    check(s3.prog.mark?.blockId === pick, 'A21 翻页后标记不变', `mark=${s3.prog.mark?.blockId}`);
    check(s3.markChip, 'A22 翻页后底栏出现「标记在… · 回到那里」');

    // 已翻页重开
    r = await openBook(win, titleA);
    let s4 = await snapshot(win, idA);
    check(r.ok && s4.pageNum === s3.pageNum, 'A23 翻页后重开：从后头那一页开始', `before=${s3.pageNum} after=${s4.pageNum}`);
    check(s4.prog.blockId === s3.prog.blockId && (s4.prog.offset || 0) === (s3.prog.offset || 0), 'A24 翻页后重开：锚点字符一致', `before=${s3.prog.blockId}@${s3.prog.offset} after=${s4.prog.blockId}@${s4.prog.offset}`);

    // 点回到标记
    await click(win, '.reader-mark-chip');
    await wait(650);
    let s5 = await snapshot(win, idA);
    check(s5.pageNum === s1.pageNum || s5.markedVisible, 'A25 「回到那里」跳到标记页', `page=${s5.pageNum} marked=${s5.markedId} visible=${s5.markedVisible}`);

    // ═════ Test B：跨页长段落 offset 精确恢复 ═════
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

    // ═════ Test C：Ctrl+B（章标题页 / 操作坞）═════
    const titleC = 'key-book';
    const idC = await bookIdOf(win, titleC);
    r = await openBook(win, titleC);
    check(r.ok, 'C1 打开 key-book');
    let c0 = await snapshot(win, idC);
    check(/^c0#/.test(c0.prog.blockId || '') && !c0.visibleParas.includes(c0.prog.blockId), 'C2 新书页首锚点是章标题（非正文段落）', `anchor=${c0.prog.blockId}`);
    await pressCtrlB(win);
    let c1 = await snapshot(win, idC);
    check(c1.prog.mark?.blockId === 'c0#0', 'C3 章标题页按 Ctrl+B：标记到本章第一段', `mark=${c1.prog.mark?.blockId}`);
    await pressCtrlB(win);
    let c2 = await snapshot(win, idC);
    check(!c2.prog.mark, 'C4 章标题页再按 Ctrl+B：取消第一段的标记', `mark=${JSON.stringify(c2.prog.mark)}`);
    await pressCtrlB(win);
    let c3 = await snapshot(win, idC);
    check(c3.prog.mark?.blockId === 'c0#0', 'C5 章标题页第三次 Ctrl+B：重新标记', `mark=${c3.prog.mark?.blockId}`);

    // 操作坞开着时，Ctrl+B 作用于坞里的段落
    const target = c0.visibleParas.find((id) => id !== 'c0#0') || c0.visibleParas[0];
    await js(win, `document.getElementById(${JSON.stringify(target)})?.click(); 1`);
    await wait(350);
    let cDock = await snapshot(win, idC);
    check(cDock.dockOpen && cDock.markLabel === '读到这', 'C6 操作坞打开在未标记段落', `label=${cDock.markLabel}`);
    await pressCtrlB(win);
    let c4 = await snapshot(win, idC);
    check(c4.prog.mark?.blockId === target && c4.dockOpen && c4.markLabel === '取消标记' && c4.dockHeader === '已标记', 'C7 操作坞开着按 Ctrl+B：标记坞内段落并保持打开', `mark=${c4.prog.mark?.blockId} label=${c4.markLabel}`);
    await pressCtrlB(win);
    let c5 = await snapshot(win, idC);
    check(!c5.prog.mark && c5.dockOpen && c5.markLabel === '读到这' && c5.dockHeader === '本段', 'C8 再按 Ctrl+B：取消标记但不关坞', `mark=${JSON.stringify(c5.prog.mark)} label=${c5.markLabel}`);

    // ═════ Test D：滚动模式 ═════
    r = await openBook(win, titleA);
    check(r.ok, 'D1 重新打开 position-book');
    await js(win, `document.querySelectorAll('.reader-nav-modes button')[1]?.click(); 1`);
    await wait(1100);
    let d0 = await snapshot(win, idA);
    check(d0.scroll && d0.visibleParas.length > 0, 'D2 切到滚动模式并出现可见段落', `visible=${d0.visibleParas.length}`);
    const dpick = d0.visibleParas.find((id) => id !== d0.prog.mark?.blockId) || d0.visibleParas[0];
    await js(win, `document.getElementById(${JSON.stringify(dpick)})?.click(); 1`);
    await wait(350);
    let d1 = await snapshot(win, idA);
    check(d1.dockOpen && d1.dockHeader === '本段' && d1.markLabel === '读到这', 'D3 滚动模式点段落：只开坞不自动标记', `${d1.dockHeader}|${d1.markLabel}`);
    const beforePos = { blockId: d0.prog.blockId, offset: d0.prog.offset || 0 };
    await clickMark(win);
    await wait(350);
    let d2 = await snapshot(win, idA);
    check(d2.prog.mark?.blockId === dpick && d2.markedId === dpick && d2.markedVisible, 'D4 滚动模式标记并高亮可见', `mark=${d2.prog.mark?.blockId} marked=${d2.markedId}`);
    check(d2.prog.blockId === beforePos.blockId && (d2.prog.offset || 0) === beforePos.offset, 'D5 滚动模式标记不改阅读位置', `before=${beforePos.blockId}@${beforePos.offset} after=${d2.prog.blockId}@${d2.prog.offset}`);
    check(d2.dockOpen && d2.markLabel === '取消标记', 'D6 滚动模式标记后操作坞保持打开');
    await clickMark(win);
    await wait(300);
    let d3 = await snapshot(win, idA);
    check(!d3.prog.mark && !d3.markedId && d3.dockOpen && d3.markLabel === '读到这', 'D7 滚动模式取消标记后可重新标记', `mark=${JSON.stringify(d3.prog.mark)} label=${d3.markLabel}`);

    console.log(failures ? `RESULT: ${failures} FAILED` : 'RESULT: ALL PASS');
    app.exit(failures ? 1 : 0);
  })().catch((e) => { console.error('ERR', e); app.exit(2); });
});
setTimeout(() => { console.error('TIMEOUT'); app.exit(3); }, 180000);
