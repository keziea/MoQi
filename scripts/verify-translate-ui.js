/**
 * 离线翻译端到端回归（界面 + IPC）：
 *   用隔离的临时书库/数据目录启动真实主进程，验证：
 *   S 状态 → I 多语种 IPC 翻译（英/日/韩/阿/俄/法/德/西 → 中文）→ 缓存 → 自动识别源语言；
 *   U 打开书 → 点段落 → 操作坞「翻译」→ 面板自动带入原文并译出中文（全角标点）→ 截图 → 复制。
 *
 * 运行：node scripts/run-electron-script.js scripts/verify-translate-ui.js
 * （需要 translate-model/ 目录；模型加载约 4–8 秒，整个脚本约 1 分钟）
 */
const { app } = require('electron');
const path = require('path'); const fs = require('fs'); const os = require('os');
const ROOT = path.join(__dirname, '..');
const CONTAINER = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-xl-'));
const SAMPLE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-xl-books-'));
const SAMPLE_DIR = path.join(SAMPLE_ROOT, '墨栖书库'); fs.mkdirSync(SAMPLE_DIR, { recursive: true });
const paras = [
  '第1章 外语段落',
  '',
  '【英语】The weather is very nice today. Let us go for a walk in the park after lunch, and then read a book together.',
  '',
  '【日语】今日はいい天気ですね。図書館で本を読みましょう。',
  '',
  '【韩语】오늘 날씨가 정말 좋네요. 같이 산책할까요?',
  '',
  '【法语】La lecture est un voyage intérieur qui nous aide à mieux comprendre le monde.',
  '',
  '【德语】Lesen öffnet Türen und hilft uns, die Welt besser zu verstehen.',
  '',
  '【俄语】Чтение книг помогает нам понимать мир и самих себя.',
  '',
  '【阿拉伯语】القراءة تفتح أبواب المعرفة وتجعل الحياة أكثر جمالا.',
  '',
  '【西班牙语】La lectura es un placer que nos acompaña toda la vida.',
];
for (let i = 0; i < 24; i++) paras.push('', `【补白${i + 1}】山里的风从窗缝里进来，带着松针和湿土的气味。他坐在灯下，把今天走的路又数了一遍，觉得每一条都比昨天更长一点。`);
fs.writeFileSync(path.join(SAMPLE_DIR, '外语翻译测试.txt'), paras.join('\n'), 'utf8');
app.setAppPath(ROOT);
app.setPath('appData', CONTAINER);
app.setPath('userData', path.join(CONTAINER, 'runtime'));
app.setPath('documents', SAMPLE_ROOT);
process.env.MOQI_TRANSLATE_MODEL = path.join(ROOT, 'translate-model');
require(path.join(ROOT, 'dist-electron/electron/main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(ok, label, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail ? ' :: ' + String(detail).slice(0, 240) : '')); if (!ok) failures++; }
const js = (win, c) => win.webContents.executeJavaScript(c);
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, message) => { if (level >= 2) console.log('[renderer]', String(message).slice(0, 300)); });
  (async () => {
    win.setSize(1320, 824); win.showInactive();
    await new Promise((res) => { if (win.webContents.isLoading()) win.webContents.once('did-finish-load', res); else res(); });
    for (let i = 0; i < 30; i++) { await wait(500); if ((await js(win, `window.moqi.library.list().then(b=>b.length)`)) >= 1) break; }
    await win.reload(); await wait(2200);

    const st0 = await js(win, `window.moqi.translate.status()`);
    check(st0.installed === true && st0.ready === false, 'S1 状态：模型已安装、尚未加载', JSON.stringify(st0));

    // IPC 直接测多语言（首次调用包含加载模型）
    const cases = [
      ['eng_Latn', 'The weather is very nice today. Let us go for a walk in the park after lunch.', '晴'],
      ['jpn_Jpan', '今日はいい天気ですね。図書館で本を読みましょう。', '図|図書|本'],
      ['kor_Hang', '오늘 날씨가 정말 좋네요. 같이 산책할까요?', '今天|天气|散步'],
      ['arb_Arab', 'القراءة تفتح أبواب المعرفة وتجعل الحياة أكثر جمالا.', '阅读|知识|生活'],
      ['rus_Cyrl', 'Чтение книг помогает нам понимать мир и самих себя.', '阅读|世界|自己'],
      ['fra_Latn', 'La lecture est un voyage intérieur qui nous aide à mieux comprendre le monde.', '阅读|世界|理解'],
      ['deu_Latn', 'Lesen öffnet Türen und hilft uns, die Welt besser zu verstehen.', '阅读|世界|理解|门'],
      ['spa_Latn', 'La lectura es un placer que nos acompaña toda la vida.', '阅读|一生|陪伴'],
    ];
    const t0 = Date.now();
    for (const [code, text, re] of cases) {
      const r = await js(win, `window.moqi.translate.text({ text: ${JSON.stringify(text)}, from: ${JSON.stringify(code)}, to: 'zho_Hans' })`);
      check(r.ok && /[\u4e00-\u9fff]/.test(r.text) && r.text.length > 3, `I ${code} 翻译出中文`, `"${r.text}" (${r.elapsedMs}ms cached=${r.cached})`);
      if (process.env.VERBOSE) console.log('   ', code, '=>', r.text);
      if (code === 'eng_Latn') console.log('FIRST_MS', Date.now() - t0, 'load+translate');
    }
    const st1 = await js(win, `window.moqi.translate.status()`);
    check(st1.ready === true, 'S2 状态：模型已就绪', JSON.stringify(st1));
    // 缓存
    const r2 = await js(win, `window.moqi.translate.text({ text: 'The weather is very nice today. Let us go for a walk in the park after lunch.', from: 'eng_Latn', to: 'zho_Hans' })`);
    check(r2.ok && r2.cached === true && r2.elapsedMs < 200, 'S3 重复翻译走缓存', `${r2.elapsedMs}ms`);
    // 自动源语言兜底
    const r3 = await js(win, `window.moqi.translate.text({ text: 'Bonjour, comment allez-vous aujourd hui?', to: 'zho_Hans' })`);
    check(r3.ok && r3.detected === true && /[\u4e00-\u9fff]/.test(r3.text), 'S4 未给源语言时主进程兜底识别并翻译', JSON.stringify({from:r3.from,text:r3.text}));

    // UI：打开书 → 点“英语”段落 → 操作坞翻译 → 面板自动翻译
    await js(win, `document.querySelectorAll('.ws-nav-item')[1]?.click(); 1`); await wait(700);
    await js(win, `document.querySelector('.book-card-main')?.click(); 1`); await wait(900);
    await js(win, `Array.from(document.querySelectorAll('button')).find((x)=>{const t=(x.textContent||'').replace(/\\s+/g,'');return t==='阅读'||t==='继续阅读';})?.click(); 1`);
    for (let i = 0; i < 80; i++) { await wait(200); if (await js(win, `!!document.querySelector('.reader-page-clip.is-ready')`)) break; }
    await wait(700);
    const enId = await js(win, `(() => { const el = Array.from(document.querySelectorAll('.reader-page-flow .blk-p')).find(b => (b.textContent||'').startsWith('【英语】')); return el?.id || null; })()`);
    check(!!enId, 'U1 当前页有英语段落', String(enId));
    const hasDockTrans = await js(win, `document.getElementById(${JSON.stringify(enId)})?.click(); 1`);
    await wait(400);
    check(await js(win, `!!document.querySelector('.para-dock [data-action="translate"]')`), 'U2 段落操作坞有「翻译」按钮');
    await js(win, `document.querySelector('.para-dock [data-action="translate"]')?.click(); 1`);
    await wait(500);
    check(await js(win, `!!document.querySelector('.xl-input')`), 'U3 翻译面板打开并带入段落原文');
    const inputText = await js(win, `document.querySelector('.xl-input')?.value || ''`);
    check(inputText.includes('The weather is very nice'), 'U4 原文带入正确', inputText.slice(0, 50));
    let resText = '';
    for (let i = 0; i < 100; i++) {
      await wait(250);
      resText = await js(win, `document.querySelector('.xl-result-text')?.textContent || ''`);
      if (resText) break;
    }
    check(/[\u4e00-\u9fff]/.test(resText) && resText.length > 4, 'U5 面板自动翻译出中文', resText.slice(0, 80));
    check(/[，。？！]/.test(resText) && !/[\u4e00-\u9fff][,.;?!]/.test(resText), 'U5b 中文译文标点已换成全角（不出现「汉字+半角标点」）', resText.slice(0, 80));
    const meta = await js(win, `document.querySelector('.xl-result-meta')?.textContent || ''`);
    check(meta.includes('英语') && meta.includes('中文'), 'U6 译文标注源语言与目标语言', meta);
    fs.writeFileSync(path.join(ROOT, '.tmp', 'shot-translate.png'), (await win.webContents.capturePage()).toPNG());
    // 复制按钮不报错
    await js(win, `document.querySelector('.xl-copy')?.click(); 1`); await wait(300);

    console.log(failures ? `RESULT: ${failures} FAILED` : 'RESULT: ALL PASS');
    app.exit(failures ? 1 : 0);
  })().catch((e) => { console.error('ERR', e && e.stack || e); app.exit(2); });
});
setTimeout(() => { console.error('TIMEOUT'); app.exit(3); }, 180000);

