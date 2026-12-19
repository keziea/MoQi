/**
 * 阅读页细节回归（Electron 端到端）：
 *   1. 弹层（选句记笔记 / 笔记编辑）打开时，方向键不翻页、Esc 只关弹层不退出阅读页
 *   2. 滚动模式下操作坞与正文 / 标记高亮互不重叠（960×640），页面无横向溢出
 *   3. 滚动模式：标记段在屏幕内不浮「回到那里」；滚远后出现；点一下能跳回并高亮
 *
 * 运行：node scripts/run-electron-script.js scripts/verify-reader-details.js
 */
const { app } = require('electron');
const path = require('path'); const fs = require('fs'); const os = require('os');
const ROOT = path.join(__dirname, '..');
const CONTAINER = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-details-'));
const SAMPLE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-details-books-'));
const SAMPLE_DIR = path.join(SAMPLE_ROOT, '墨栖书库'); fs.mkdirSync(SAMPLE_DIR, { recursive: true });
{
  const paras = [];
  for (let c = 1; c <= 6; c++) {
    paras.push(`第${c}章 细节检查`, '');
    for (let p = 1; p <= 14; p++) {
      paras.push(`【C${c}P${p}】窗外的雨下了一夜，屋檐下的水线一根一根落进石槽里。他把书翻到上次折角的那一页，又把灯芯拨亮了一点，继续往下读。远处有人敲钟，声音被雨泡软了，落在瓦上，像一句没说完的话。第${c}章第${p}段。`, '');
    }
  }
  fs.writeFileSync(path.join(SAMPLE_DIR, 'details-book.txt'), paras.join('\n'), 'utf8');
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
const key = (win, k, extra = {}) => js(win, `window.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key: k, ...extra })})); 1`);

app.on('browser-window-created', (_e, win) => {
  (async () => {
    win.setSize(960, 640); win.showInactive();
    await new Promise((res) => { if (win.webContents.isLoading()) win.webContents.once('did-finish-load', res); else res(); });
    for (let i = 0; i < 30; i++) { await wait(500); if ((await js(win, `window.moqi.library.list().then(b=>b.length)`)) >= 1) break; }
    await win.reload(); await wait(2200);
    await js(win, `document.querySelectorAll('.ws-nav-item')[1]?.click(); 1`); await wait(700);
    await js(win, `document.querySelector('.book-card-main')?.click(); 1`); await wait(900);
    await js(win, `Array.from(document.querySelectorAll('button')).find((x)=>{const t=(x.textContent||'').replace(/\\s+/g,'');return t==='阅读'||t==='继续阅读';})?.click(); 1`);
    for (let i = 0; i < 50; i++) { await wait(200); if (await js(win, `!!document.querySelector('.reader-page-clip.is-ready')`)) break; }
    await wait(600);
    // 先跳过首次引导提示
    await wait(2200);

    const pageNum = () => js(win, `document.querySelector('.reader-page-num')?.textContent || ''`);
    const readerAlive = () => js(win, `!!document.querySelector('.reader-root')`);

    // ── 1. 分页：选句记笔记弹层打开时，方向键不翻页、Esc 不退出阅读页 ──
    const p0 = await pageNum();
    const pick = await js(win, `(() => { const clip=document.querySelector('.reader-page-clip'); const cr=clip.getBoundingClientRect(); const els=Array.from(clip.querySelectorAll('.blk-p')).filter((el)=>{const r=el.getBoundingClientRect(); return r.height>0 && r.top>=cr.top && r.bottom<=cr.bottom && r.left>=cr.left-2 && r.right<=cr.right+2;}); const el=els[1]||els[0]; el?.click(); return el?.id||null; })()`);
    check(!!pick, 'T1 分页页首找到可点段落', String(pick));
    await wait(350);
    await js(win, `document.querySelector('.para-dock [data-action="note"]')?.click(); 1`);
    await wait(350);
    check(await js(win, `!!document.querySelector('.scope-root')`), 'T2 点「写笔记」打开选句弹层');
    await key(win, 'ArrowRight'); await wait(300);
    check((await pageNum()) === p0, 'T3 选句弹层打开时按 → 不翻页', `before=${p0} after=${await pageNum()}`);
    await key(win, 'Escape'); await wait(350);
    check(!(await js(win, `!!document.querySelector('.scope-root')`)) && (await readerAlive()), 'T4 Esc 关闭选句弹层，不退出阅读页');

    // 再开一次：确认整段 → 打开笔记编辑器 → Esc 只关编辑器
    await js(win, `document.getElementById(${JSON.stringify(pick)})?.click(); 1`); await wait(350);
    await js(win, `document.querySelector('.para-dock [data-action="note"]')?.click(); 1`); await wait(350);
    await js(win, `document.querySelector('.scope-ok')?.click(); 1`); await wait(400);
    check(await js(win, `!!document.querySelector('.note-editor, [role="dialog"] textarea') || !!document.querySelector('textarea')`), 'T5 确认范围后打开笔记编辑器');
    const p1 = await pageNum();
    await key(win, 'ArrowRight'); await wait(300);
    check((await pageNum()) === p1, 'T6 笔记编辑器打开时按 → 不翻页', `before=${p1} after=${await pageNum()}`);
    await key(win, 'Escape'); await wait(350);
    check(!(await js(win, `!!document.querySelector('textarea')`)) && (await readerAlive()), 'T7 Esc 关闭笔记编辑器，不退出阅读页');
    check((await js(win, `!!document.querySelector('.reader-page-clip.is-ready')`)), 'T8 关闭弹层后仍在阅读页');

    // ── 2. 滚动模式：操作坞、标记高亮、正文互不重叠；无横向溢出 ──
    await js(win, `document.querySelectorAll('.reader-nav-modes button')[1]?.click(); 1`);
    await wait(1100);
    check(await js(win, `!!document.querySelector('.reader-scroll')`), 'T9 切到滚动模式');
    const dpick = await js(win, `(() => { const sc=document.querySelector('.reader-scroll'); const cr=sc.getBoundingClientRect(); const els=Array.from(sc.querySelectorAll('.blk-p')).filter((el)=>{const r=el.getBoundingClientRect(); return r.height>0 && r.top>=cr.top+8 && r.bottom<=cr.bottom-8;}); const el=els[1]||els[0]; el?.click(); return el?.id||null; })()`);
    check(!!dpick, 'T10 滚动模式选中可见段落', String(dpick));
    await wait(350);
    await js(win, `document.querySelector('.para-dock [data-action="mark"]')?.click(); 1`);
    await wait(500);
    const geom = await js(win, `(() => {
      const dock=document.querySelector('.para-dock'); const marked=document.querySelector('.reader-scroll .blk.marked');
      const dr=dock?.getBoundingClientRect(); const mr=marked?.getBoundingClientRect();
      const overlap=(a,b)=>!!(a&&b)&&!(a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom);
      const sc=document.querySelector('.reader-scroll');
      return { dock: dr?{x:Math.round(dr.x),right:Math.round(dr.right),w:Math.round(dr.width),layout:dock.dataset.layout}:null, markRight: mr?Math.round(mr.right):null, overlap: overlap(dr,mr), docOver: document.documentElement.scrollWidth-window.innerWidth, scOver: sc?sc.scrollWidth-sc.clientWidth:0 };
    })()`);
    check(!!geom.dock && !geom.overlap, 'T11 操作坞不压住已标记段落', JSON.stringify(geom));
    check(geom.docOver <= 1 && geom.scOver <= 1, 'T12 960×640 滚动模式无横向溢出', JSON.stringify(geom));

    // ── 3. 滚动模式：标记段在屏幕内不浮「回到那里」；滚远出现并可跳回 ──
    check(!(await js(win, `(document.body.innerText||'').includes('上次标记')`)), 'T13 标记段就在屏幕上时，不浮「上次标记」提示');
    await js(win, `document.querySelector('.para-dock-close')?.click(); 1`); await wait(200);
    await js(win, `(() => { const sc=document.querySelector('.reader-scroll'); sc.scrollTop += 3400; sc.dispatchEvent(new Event('scroll')); return sc.scrollTop; })()`);
    await wait(900);
    const chip = await js(win, `(() => { const btn=Array.from(document.querySelectorAll('button')).find((b)=>(b.textContent||'').includes('上次标记')); if(!btn) return null; const r=btn.getBoundingClientRect(); return { text:(btn.textContent||'').replace(/\\s+/g,' ').trim().slice(0,40), x:Math.round(r.x), y:Math.round(r.y) }; })()`);
    check(!!chip, 'T14 滚远后出现「上次标记 / 回到那里」', JSON.stringify(chip));
    if (chip) {
      await js(win, `Array.from(document.querySelectorAll('button')).find((b)=>(b.textContent||'').includes('上次标记'))?.click(); 1`);
      await wait(1100);
      const back = await js(win, `(() => { const marked=document.querySelector('.reader-scroll .blk.marked'); if(!marked) return { visible:false, present:false }; const r=marked.getBoundingClientRect(); const sc=document.querySelector('.reader-scroll').getBoundingClientRect(); return { visible: r.bottom>sc.top+4 && r.top<sc.bottom-4, present:true, id:marked.id, top:Math.round(r.top) }; })()`);
      check(back.visible, 'T15 点「回到那里」回到标记段并高亮可见', JSON.stringify(back));
      check(!(await js(win, `(document.body.innerText||'').includes('上次标记')`)), 'T16 回到标记段后提示自动收起');
    }

    console.log(failures ? `RESULT: ${failures} FAILED` : 'RESULT: ALL PASS');
    app.exit(failures ? 1 : 0);
  })().catch((e) => { console.error('ERR', e); app.exit(2); });
});
setTimeout(() => { console.error('TIMEOUT'); app.exit(3); }, 120000);
