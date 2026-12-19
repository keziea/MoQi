/**
 * 全字库词典升级回归（数据 + Electron 端到端）。
 *
 * 运行：node scripts/run-electron-script.js scripts/verify-dict-upgrade.js
 * 覆盖：
 *   D 数据：10 万+ 汉字（含扩展 A–J）、5.4 万词语、读音/部首/笔画/康熙/英文/异体/多语言读音；
 *   U UI：首页生僻字段落点「查字」→ 逐字查 龘 / 㐀 / 𠮷 / 𪚥 / 䶮 / 𬭚 / 𰻞；
 *       字词卡展示完整、扩展区字可点中（UTF-16 代理对）、关联字形可点、无「暂未收录」报错；
 *   W 词语：选「鲸鱼」（v0.10.1 旧词库没有、新词库收录）→ 查词成功。
 */
const { app } = require('electron');
const path = require('path'); const fs = require('fs'); const os = require('os');
const ROOT = path.join(__dirname, '..');
const CONTAINER = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-dictup-'));
const SAMPLE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-dictup-books-'));
const SAMPLE_DIR = path.join(SAMPLE_ROOT, '墨栖书库'); fs.mkdirSync(SAMPLE_DIR, { recursive: true });

const paras = [
  '第1章 字库升级',
  '',
  '【生僻】龘 㐀 𠮷 𪚥 䶮 𬭚 𰻞 〇 㐃 这几个字以前查不到。',
  '',
  '【词语】鲸鱼在深海里游，姥爷在灯下讲从前的故事；魑魅魍魉，爨桂炊玉，都是纸上的字。',
  '',
  '【扩展】𠀀 𠀋 𠮷 土口为吉，龍行龘龘，火光为爨。',
  '',
  '第2章 更多词语',
  '',
  '【词语】他读到魑魅魍魉四个字，又看见龘字和生僻的㐀字，觉得字典终于全了。',
];
for (let i = 0; i < 20; i++) {
  paras.push('', `【补白${i + 1}】山里的风从窗缝里进来，带着松针和湿土的气味。他坐在灯下，把今天走的路又数了一遍，觉得每一条都比昨天更长一点。远处有人敲钟，声音被雨泡软了，落在屋檐上，像一句没说完的话。`);
}
fs.writeFileSync(path.join(SAMPLE_DIR, '字库升级测试.txt'), paras.join('\n'), 'utf8');

app.setAppPath(ROOT);
app.setPath('appData', CONTAINER);
app.setPath('userData', path.join(CONTAINER, 'runtime'));
app.setPath('documents', SAMPLE_ROOT);
require(path.join(ROOT, 'dist-electron/electron/main.js'));

let failures = 0;
function check(ok, label, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail ? ' :: ' + String(detail).slice(0, 220) : ''));
  if (!ok) failures++;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (win, c) => win.webContents.executeJavaScript(c);

// ───── 数据层检查 ─────
const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/assets/dict/dict.json'), 'utf8'));
const charKeys = Object.keys(dict.chars);
const wordKeys = Object.keys(dict.words);
check(dict.v === 3, 'D1 词典结构版本 v3', dict.v);
check(charKeys.length >= 103000, 'D2 汉字覆盖 10 万+（含扩展区）', charKeys.length);
check(wordKeys.length >= 80000, 'D3 词语 + 成语覆盖 8 万+', wordKeys.length);
const stat = { readings: 0, radical: 0, strokes: 0, structure: 0, modern: 0, kangxi: 0, en: 0, variants: 0, misc: 0 };
for (const k of charKeys) {
  const t = dict.chars[k];
  if (String(t[0] || '').trim()) stat.readings++;
  if (String(t[1] || '').trim()) stat.radical++;
  if (Number(t[2]) > 0) stat.strokes++;
  if (String(t[3] || '').trim()) stat.structure++;
  if (String(t[4] || '').trim()) stat.modern++;
  if (String(t[5] || '').trim()) stat.en++;
  if (String(t[6] || '').trim()) stat.variants++;
  if (String(t[7] || '').trim()) stat.misc++;
  if (String(t[8] || '').trim()) stat.kangxi++;
}
check(stat.readings >= 45000, 'D4 有普通话读音的字 ≥ 4.5 万', stat.readings);
check(stat.structure >= 86000, 'D4b 有字形拆解（IDS）的字 ≥ 8.6 万', stat.structure);
check(stat.radical >= 102000, 'D5 有部首的字 ≥ 10.2 万', stat.radical);
check(stat.strokes >= 102000, 'D6 有笔画的字 ≥ 10.2 万', stat.strokes);
check(stat.modern >= 14800, 'D7 现代汉语释义 ≥ 1.48 万', stat.modern);
check(stat.kangxi >= 35000, 'D8 康熙字典补充释义 ≥ 3.5 万', stat.kangxi);
check(stat.en >= 23000, 'D9 Unihan 英文释义 ≥ 2.3 万', stat.en);
check(stat.strokes === charKeys.length && stat.readings + stat.kangxi + stat.en > 40000, 'D10 多数生僻字至少有读音/释义之一', JSON.stringify(stat));
const rareExpect = {
  '龘': { read: 'dá', strokes: 48, radical: '龍' },
  '㐀': { read: 'qiū', strokes: 5, kangxi: true, en: true },
  '𠮷': { read: 'jí', strokes: 6, variants: '吉', misc: '日' },
  '𪚥': { read: 'zhé', strokes: 64, en: true },
  '䶮': { read: 'yǎn', variants: '龑' },
  '𬭚': { read: 'chún', strokes: 13, variant: '錞' },
  '𰻞': { read: 'biáng', strokes: 58 },
  '㸚': { read: 'lǐ' },
  '𠀀': { read: 'hē' },
};
for (const [ch, exp] of Object.entries(rareExpect)) {
  const t = dict.chars[ch];
  let ok = !!t;
  if (ok && exp.read) ok = String(t[0]).split('|').includes(exp.read);
  if (ok && exp.strokes) ok = Number(t[2]) === exp.strokes;
  if (ok && exp.radical) ok = t[1] === exp.radical;
  if (ok && exp.kangxi) ok = !!String(t[8] || '').trim();
  if (ok && exp.en) ok = !!String(t[5] || '').trim();
  if (ok && exp.variants) ok = String(t[6] || '').split('|').includes(exp.variants);
  if (ok && exp.variant) ok = String(t[6] || '').split('|').includes(exp.variant);
  if (ok && exp.misc) ok = String(t[7] || '').includes(exp.misc + ':');
  check(ok, `D11 生僻字条目 ${ch}`, JSON.stringify(t));
}
check(!!dict.words['鲸鱼'] && ('鲸鱼' in dict.words), 'D12 新增词条「鲸鱼」已收录', dict.words['鲸鱼']?.[0]);
check(!!dict.words['阿鼻地狱'] && String(dict.words['阿鼻地狱'][1]).includes('佛教'), 'D13 成语「阿鼻地狱」已收入（含拼音与释义）', dict.words['阿鼻地狱']?.[0]);
check(!!dict.words['画蛇添足'] && String(dict.words['画蛇添足'][1]).includes('多余'), 'D14 成语「画蛇添足」已收入', dict.words['画蛇添足']?.[0]);
check(String(dict.chars['龘'][3]) === '⿱龍龖' && String(dict.chars['𬭚'][3]) === '⿰钅享' && String(dict.chars['㐀'][3]) === '⿱卝一', 'D15 字形拆解字段正确', [dict.chars['龘'][3], dict.chars['𬭚'][3], dict.chars['㐀'][3]].join(' '));

// ───── Electron UI 检查 ─────
app.on('browser-window-created', (_e, win) => {
  (async () => {
    win.setSize(1320, 824); win.showInactive();
    await new Promise((res) => { if (win.webContents.isLoading()) win.webContents.once('did-finish-load', res); else res(); });
    for (let i = 0; i < 30; i++) { await wait(500); if ((await js(win, `window.moqi.library.list().then(b=>b.length)`)) >= 1) break; }
    await win.reload(); await wait(2200);
    await js(win, `document.querySelectorAll('.ws-nav-item')[1]?.click(); 1`); await wait(700);
    await js(win, `document.querySelector('.book-card-main')?.click(); 1`); await wait(900);
    await js(win, `Array.from(document.querySelectorAll('button')).find((x)=>{const t=(x.textContent||'').replace(/\\s+/g,'');return t==='阅读'||t==='继续阅读';})?.click(); 1`);
    for (let i = 0; i < 80; i++) { await wait(200); if (await js(win, `!!document.querySelector('.reader-page-clip.is-ready')`)) break; }
    await wait(700);
    const id = await js(win, `(() => { const el = Array.from(document.querySelectorAll('.reader-page-flow .blk-p')).find(b => (b.textContent||'').includes('【生僻】')); return el?.id || null; })()`);
    check(!!id, 'U1 首页定位到生僻字段落', id);
    if (id) {
      await js(win, `document.getElementById(${JSON.stringify(id)})?.click(); 1`); await wait(350);
      const tLookup = Date.now();
      await js(win, `document.querySelector('.para-dock [data-action="lookup"]')?.click(); 1`); await wait(350);
      const charHit = (ch) => js(win, `(() => {
        const el = document.getElementById(${JSON.stringify(id)});
        if (!el) return null;
        const target = ${JSON.stringify(ch)};
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node; while ((node = walker.nextNode())) {
          const t = node.data || ''; const i = t.indexOf(target);
          if (i >= 0) {
            const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + target.length);
            const r = range.getBoundingClientRect();
            return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
          }
        }
        return null;
      })()`);
      const readCard = async (term) => {
        for (let i = 0; i < 70; i++) {
          await wait(100);
          const card = await js(win, `(() => {
            const c = document.querySelector('.dict-card');
            if (!c || document.querySelector('.dict-skeleton')) return null;
            if ((c.querySelector('.dict-term')?.textContent || '') !== ${JSON.stringify(term)}) return null;
            return {
              term: c.querySelector('.dict-term')?.textContent || '',
              reading: c.querySelector('.dict-reading')?.textContent || '',
              meta: c.querySelector('.dict-meta')?.innerText?.replace(/\\s+/g, ' ') || '',
              senses: c.querySelector('.dict-senses')?.innerText?.replace(/\\s+/g, ' ') || '',
              classic: c.querySelector('.dict-classic')?.innerText?.replace(/\\s+/g, ' ') || '',
              en: c.querySelector('.dict-en')?.innerText?.replace(/\\s+/g, ' ') || '',
              misc: c.querySelector('.dict-misc-grid')?.innerText?.replace(/\\s+/g, ' ') || '',
              variants: c.querySelector('.dict-variants')?.innerText?.replace(/\\s+/g, ' ') || '',
              rare: c.querySelector('.dict-empty--rare')?.innerText?.replace(/\\s+/g, ' ') || '',
              structure: c.querySelector('.dict-structure')?.innerText?.replace(/\\s+/g, ' ') || '',
              hint: c.querySelector('.dict-reading-hint')?.innerText?.replace(/\\s+/g, ' ') || '',
              error: c.querySelector('.dict-error')?.innerText?.replace(/\\s+/g, ' ') || '',
              empty: c.querySelector('.dict-empty:not(.dict-empty--rare)')?.innerText?.replace(/\\s+/g, ' ') || '',
            };
          })()`);
          if (card) return card;
        }
        return null;
      };
      const clickChar = async (ch) => {
        const hit = await charHit(ch);
        if (!hit) return null;
        win.webContents.sendInputEvent({ type: 'mouseMove', x: hit.x, y: hit.y });
        win.webContents.sendInputEvent({ type: 'mouseDown', x: hit.x, y: hit.y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseUp', x: hit.x, y: hit.y, button: 'left', clickCount: 1 });
        return readCard(ch);
      };

      let c = await clickChar('龘');
      const firstMs = Date.now() - tLookup;
      check(!!c && c.reading === 'dá' && c.meta.includes('48 画') && c.meta.includes('U+9F98') && c.senses.includes('龙飞舞状'), 'U2 查「龘」：dá / 48 画 / U+9F98 / 释义', JSON.stringify(c));
      check(firstMs < 6000, 'U3 首次查字（含加载全字库）在 6 秒内出结果', `${firstMs}ms`);

      c = await clickChar('㐀');
      check(!!c && c.reading === 'qiū' && c.classic.includes('正字通') && c.en.includes('hillock') && c.meta.includes('U+3400'), 'U4 查「㐀」：康熙释义 + Unihan 英文 + Unicode', JSON.stringify(c));

      c = await clickChar('𠮷');
      check(!!c && c.meta.includes('口') && c.meta.includes('6 画') && c.meta.includes('U+20BB7'), 'U5 查扩展 B「𠮷」：部首口 / 6 画 / U+20BB7', JSON.stringify(c));
      check(!!c && c.reading === 'jí', 'U5b 「𠮷」由异体字「吉」继承读音 jí', c?.reading);
      check(!!c && c.structure.includes('上下结构') && c.structure.includes('土') && c.structure.includes('口'), 'U5c 「𠮷」展示拆字（上下结构 土 + 口）', c?.structure);
      check(!!c && c.misc.includes('日') && c.variants.includes('吉'), 'U7 「𠮷」给出日文读音与关联字形「吉」', `${c?.misc} | ${c?.variants}`);
      if (c) {
        await js(win, `document.querySelector('.dict-variants .dict-variant-chip')?.click(); 1`);
        const cj = await readCard('吉');
        check(!!cj && cj.reading.includes('jí') && cj.senses.includes('吉利'), 'U8 点关联字形「吉」→ 切到「吉」的完整字条', JSON.stringify(cj));
      }

      c = await clickChar('龘');
      // v0.12 起拆字区不再输出原始 IDS 串（⿱龍龖），改成「结构名 + 人话表达式 + 可点部件」。
      check(!!c && c.structure.includes('上下结构') && c.structure.includes('龍 + 龖'), 'U8b 「龘」拆字：上下结构，表达式「龍 + 龖」', c?.structure);
      if (c) {
        const parts = await js(win, `[...document.querySelectorAll('.dict-card .dict-part b')].map((b) => b.textContent || '')`);
        check(Array.isArray(parts) && parts.includes('龍') && parts.includes('龖'), 'U8d 「龘」拆字部件渲染为可点按钮（龍 / 龖）', JSON.stringify(parts));
        await js(win, `document.querySelector('.dict-card .dict-part')?.click(); 1`);
        const cp = await readCard('龍');
        check(!!cp && cp.reading.includes('lóng'), 'U8e 点部件「龍」→ 切到「龍」字条', JSON.stringify({ t: cp?.term, r: cp?.reading }));
      }

      c = await clickChar('㐃');
      check(!!c && c.reading.includes('读音资料未收') && c.structure.includes('上下结构') && c.structure.includes('△') && c.rare.includes('已收录这个字的基本字形资料') && !c.error, 'U8c 缺读音扩展区字「㐃」：有拆字 + 清晰说明，不报「暂未收录」', JSON.stringify({ r: c?.reading, s: c?.structure, rare: c?.rare, hint: c?.hint }));

      c = await clickChar('𪚥');
      check(!!c && c.reading === 'zhé' && c.meta.includes('64 画') && c.en.includes('verbose') && c.meta.includes('U+2A6A5'), 'U9 查扩展 B「𪚥」：zhé / 64 画 / 英文释义', JSON.stringify({ r: c?.reading, m: c?.meta, e: c?.en }));

      c = await clickChar('䶮');
      check(!!c && c.reading === 'yǎn' && c.variants.includes('龑') && c.en.includes('personal names'), 'U10 查扩展 A「䶮」：yǎn / 关联字形龑 / 英文', JSON.stringify({ r: c?.reading, v: c?.variants, e: c?.en }));

      c = await clickChar('𬭚');
      check(!!c && c.reading.includes('chún') && c.meta.includes('13 画') && c.meta.includes('U+2CB5A') && c.en.includes('instrument'), 'U11 查扩展 E「𬭚」（修复代理对命中）：chún / U+2CB5A', JSON.stringify({ t: c?.term, r: c?.reading, m: c?.meta, e: c?.en }));

      c = await clickChar('𰻞');
      check(!!c && c.reading === 'biáng' && c.meta.includes('58 画') && c.meta.includes('U+30EDE'), 'U12 查扩展 G「𰻞」：biáng / 58 画 / U+30EDE', JSON.stringify({ t: c?.term, r: c?.reading, m: c?.meta }));

      // 关卡片 / 操作坞，再测选词查词（新增词条「鲸鱼」）
      await js(win, `document.querySelector('.dict-card [aria-label="关闭"]')?.click(); 1`); await wait(350);
      await js(win, `document.querySelector('.para-dock-close')?.click(); 1`); await wait(300);
      const sel = await js(win, `(() => {
        const blocks = Array.from(document.querySelectorAll('.reader-page-flow .blk-p'));
        for (const el of blocks) {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let node; while ((node = walker.nextNode())) {
            const t = node.data || ''; const i = t.indexOf('鲸鱼');
            if (i >= 0) {
              const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 2);
              const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
              document.dispatchEvent(new Event('selectionchange'));
              return { ok: true, text: t.slice(i, i + 2) };
            }
          }
        }
        return { ok: false };
      })()`);
      check(sel.ok, 'W1 选中新增词条「鲸鱼」', JSON.stringify(sel));
      await wait(500);
      const clickedWord = await js(win, `(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => (x.textContent || '').replace(/\\s+/g, '') === '查词'); if (b) { b.click(); return true; } return false; })()`);
      check(clickedWord, 'W2 划词工具条出现并可点「查词」');
      const wc = await readCard('鲸鱼');
      check(!!wc && wc.reading.includes('jīngyú') && wc.senses.includes('鲸的俗称') && !wc.empty, 'W3 查词「鲸鱼」成功（旧词库未收）', JSON.stringify(wc));
    }
    console.log(failures ? `RESULT: ${failures} FAILED` : 'RESULT: ALL PASS');
    app.exit(failures ? 1 : 0);
  })().catch((e) => { console.error('ERR', e); app.exit(2); });
});
setTimeout(() => { console.error('TIMEOUT'); app.exit(3); }, 120000);
