import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { ipc, type TranslatePackProgress, type TranslateProgress, type TranslateStatus } from '@/lib/ipc';
import {
  COMMON_LANG_COUNT,
  TARGET_LANG,
  TRANSLATE_LANGS,
  langName,
} from '@shared/translateLangs';
import { TRANSLATE_PACK } from '@shared/translatePack';
import { detectLanguage } from '@/lib/langDetect';
import { toast } from '@/lib/toast';

interface Props {
  open: boolean;
  /** 打开时带入的原文（划词 / 段落 / 粘贴） */
  seedText: string;
  /** 每次带入新原文递增，用来触发一次自动翻译 */
  seedNonce: number;
  onClose: () => void;
}

const MAX_LEN = 30000;

function fmtMB(n: number): string {
  if (n >= 1048576) return `${(n / 1048576).toFixed(0)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function TranslatePanel({ open, seedText, seedNonce, onClose }: Props) {
  const [text, setText] = useState('');
  const [from, setFrom] = useState('auto');
  const [to, setTo] = useState(TARGET_LANG);
  const [detected, setDetected] = useState<{ code: string; confident: boolean } | null>(null);
  const [status, setStatus] = useState<TranslateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'translate'>('idle');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{
    text: string;
    from: string;
    to: string;
    elapsedMs: number;
    cached: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pack, setPack] = useState<{
    busy: boolean;
    percent: number | null;
    doneBytes: number;
    totalBytes: number;
  }>({ busy: false, percent: null, doneBytes: 0, totalBytes: 0 });
  const [packError, setPackError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const pendingAutoRef = useRef<{ text: string; nonce: number } | null>(null);
  const lastSeedRef = useRef(-1);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const commonLangs = useMemo(() => TRANSLATE_LANGS.slice(0, COMMON_LANG_COUNT), []);
  const otherLangs = useMemo(() => TRANSLATE_LANGS.slice(COMMON_LANG_COUNT), []);

  const refreshStatus = useCallback(async () => {
    try {
      const st = await ipc.translate.status();
      setStatus(st);
      if (st.error) setError(st.error);
      // 打开面板时后台已经在自动下载：把进度条同步出来（后续进度由事件推送）
      const pct = st.downloading ? st.downloadPercent : null;
      if (pct != null) {
        setPack((prev) => {
          if (prev.busy) return prev;
          const total = TRANSLATE_PACK.totalBytes || 0;
          return { busy: true, percent: pct, doneBytes: Math.round((total * pct) / 100), totalBytes: total };
        });
      }
      return st;
    } catch {
      return null;
    }
  }, []);

  const doTranslate = useCallback(
    async (rawText?: string, overrideFrom?: string, overrideTo?: string) => {
      const source = (rawText ?? text).trim();
      if (!source) return;
      if (source.length > MAX_LEN) {
        setError(`一次最多翻译 ${MAX_LEN.toLocaleString()} 字，请分段再试`);
        return;
      }
      const useFromRaw = overrideFrom ?? from;
      const useTo = overrideTo ?? to;
      const det = detectLanguage(source);
      setDetected(det);
      const fromCode = useFromRaw === 'auto' ? det.code : useFromRaw;
      if (fromCode === useTo) {
        setResult({ text: source, from: fromCode, to: useTo, elapsedMs: 0, cached: true });
        setError(null);
        setBusy(false);
        setPhase('idle');
        return;
      }
      const seq = seqRef.current + 1;
      seqRef.current = seq;
      setBusy(true);
      setPhase('translate');
      setProgress(null);
      setError(null);
      setResult(null);
      try {
        const res = await ipc.translate.text({ text: source, from: fromCode, to: useTo });
        if (seqRef.current !== seq) return;
        if (res.ok) {
          setResult({
            text: res.text,
            from: res.from,
            to: res.to,
            elapsedMs: res.elapsedMs,
            cached: res.cached,
          });
          setError(null);
        } else {
          setError(res.error || '翻译失败，请再试一次');
        }
      } catch (err) {
        if (seqRef.current !== seq) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (seqRef.current === seq) {
          setBusy(false);
          setPhase('idle');
          setProgress(null);
        }
      }
    },
    [text, from, to]
  );

  // 打开 / 刷新状态
  useEffect(() => {
    if (!open) return;
    void refreshStatus();
  }, [open, refreshStatus]);

  // 监听主进程进度
  useEffect(() => {
    if (!open) return;
    const off1 = ipc.on.translateProgress((p: TranslateProgress) => {
      if (p.phase === 'loading') setPhase('loading');
      else if (p.phase === 'translate') {
        setPhase('translate');
        if (p.done !== undefined && p.total !== undefined) setProgress({ done: p.done, total: p.total });
      }
    });
    const off2 = ipc.on.translatePackProgress((p: TranslatePackProgress) => {
      if (p.phase === 'download') {
        setPack((prev) => ({
          busy: true,
          percent: p.percent ?? prev.percent,
          doneBytes: p.doneBytes ?? prev.doneBytes,
          totalBytes: p.totalBytes ?? prev.totalBytes,
        }));
        setPackError(null);
      } else if (p.phase === 'done') {
        setPack((prev) => ({ ...prev, busy: false, percent: 100 }));
        toast('离线翻译模型已就绪');
        void refreshStatus().then((st) => {
          if (st?.installed) {
            const pending = pendingAutoRef.current;
            if (pending) void doTranslate(pending.text, 'auto', TARGET_LANG);
          }
        });
      } else if (p.phase === 'error') {
        setPack((prev) => ({ ...prev, busy: false, percent: null }));
        setPackError(p.error || '下载失败');
      }
    });
    return () => {
      off1();
      off2();
    };
  }, [open, refreshStatus, doTranslate]);

  // 带入新原文：填进输入框；若模型可用则自动翻译一次
  useEffect(() => {
    if (!open || seedNonce === lastSeedRef.current) return;
    lastSeedRef.current = seedNonce;
    seqRef.current += 1;
    setText(seedText);
    setResult(null);
    setError(null);
    setDetected(null);
    setProgress(null);
    setBusy(false);
    setPhase('idle');
    pendingAutoRef.current = seedText.trim() ? { text: seedText, nonce: seedNonce } : null;
    // 焦点放到输入框末尾，便于直接改
    const timer = window.setTimeout(() => {
      const el = areaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open, seedNonce, seedText]);

  // 模型已就绪且有待自动翻译的原文 → 自动翻
  useEffect(() => {
    if (!open) return;
    const pending = pendingAutoRef.current;
    if (!pending || busy) return;
    if (!status?.installed) return;
    pendingAutoRef.current = null;
    void doTranslate(pending.text, 'auto', TARGET_LANG);
  }, [open, status?.installed, busy, doTranslate]);

  const downloadPack = useCallback(async () => {
    setPackError(null);
    setPack({ busy: true, percent: 0, doneBytes: 0, totalBytes: TRANSLATE_PACK.totalBytes });
    try {
      const res = await ipc.translate.downloadPack();
      if (!res.ok) {
        setPack((prev) => ({ ...prev, busy: false, percent: null }));
        setPackError(res.error || '下载失败');
        await refreshStatus();
      }
    } catch (err) {
      setPack((prev) => ({ ...prev, busy: false, percent: null }));
      setPackError(err instanceof Error ? err.message : String(err));
    }
  }, [refreshStatus]);

  const cancelPack = useCallback(() => {
    void ipc.translate.cancelDownload();
  }, []);

  const copyResult = useCallback(() => {
    if (!result?.text) return;
    navigator.clipboard.writeText(result.text);
    toast('已复制译文');
  }, [result?.text]);

  const swapText = useCallback(async () => {
    try {
      const clip = (await navigator.clipboard.readText())?.slice(0, MAX_LEN) || '';
      if (!clip.trim()) {
        toast('剪贴板里没有文字');
        return;
      }
      setText(clip);
      setResult(null);
      setError(null);
      void doTranslate(clip, from, to);
    } catch {
      toast('读取剪贴板失败，可直接粘贴（Ctrl+V）');
    }
  }, [from, to, seedNonce, doTranslate]);

  const effectiveFrom = from === 'auto' ? detected?.code || '' : from;
  const installed = !!status?.installed;

  const langOptions = (
    <>
      <optgroup label="常用语言">
        {commonLangs.map((l) => (
          <option key={l.code} value={l.code}>
            {l.zh}
          </option>
        ))}
      </optgroup>
      <optgroup label="全部语言">
        {otherLangs.map((l) => (
          <option key={l.code} value={l.code}>
            {l.zh}
          </option>
        ))}
      </optgroup>
    </>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="翻译"
      width={432}
      subtitle={
        <span className="xl-sub">
          <span className="xl-offline-dot" aria-hidden />
          离线 · 202 种语言互译 · 不联网、不上传文字
        </span>
      }
    >
      {/* 未安装模型：下载离线翻译包 */}
      {status && !installed ? (
        <div className="xl-gate">
          <div className="xl-gate-icon">
            <Icon name="translate" size={26} />
          </div>
          <h3>离线翻译模型正在准备</h3>
          {status.canDownload ? (
            <>
              <p>
                离线翻译包（约 <b>{fmtMB(TRANSLATE_PACK.totalBytes)}</b>）安装后，断网也能把 200 多种语言译成中文。
                软件会在首次启动且联网时自动在后台装好——装完即永久离线可用，不需要任何设置。
                模型只存在这台电脑上，不联网、不上传你翻译的文字。
              </p>
              {pack.busy ? (
                <div className="xl-pack-progress">
                  <div className="xl-progress">
                    <div style={{ width: `${pack.percent ?? 0}%` }} />
                  </div>
                  <div className="xl-pack-meta">
                    <span>
                      正在下载 {pack.percent ?? 0}%
                      {pack.totalBytes > 0 && (
                        <em>
                          {' '}
                          · {fmtMB(pack.doneBytes)} / {fmtMB(pack.totalBytes)}
                        </em>
                      )}
                    </span>
                    <button type="button" onClick={cancelPack}>
                      取消
                    </button>
                  </div>
                  <p className="xl-pack-tip">下载过程中请保持网络连接；完成后即可永久离线使用。</p>
                </div>
              ) : (
                <button type="button" className="xl-primary" onClick={() => void downloadPack()}>
                  <Icon name="translate" size={16} />
                  下载并启用离线翻译
                </button>
              )}
              {packError && <p className="xl-error">{packError}</p>}
            </>
          ) : (
            <p>
              这个安装包没有内置翻译模型。请到发行版页面下载<b>完整版</b>（内置离线翻译模型）安装包，或重新安装最新版本。
            </p>
          )}
        </div>
      ) : (
        <>
          {/* 语言选择 */}
          <div className="xl-langs">
            <label className="xl-lang">
              <span>源语言</span>
              <select
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                aria-label="源语言"
              >
                <option value="auto">
                  自动识别{effectiveFrom ? `（${langName(effectiveFrom)}）` : ''}
                </option>
                {langOptions}
              </select>
            </label>
            <span className="xl-arrow" aria-hidden>
              <Icon name="arrow-right" size={16} />
            </span>
            <label className="xl-lang">
              <span>译为</span>
              <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="目标语言">
                {langOptions}
              </select>
            </label>
          </div>

          {/* 原文 */}
          <div className="xl-input-wrap">
            <textarea
              ref={areaRef}
              className="xl-input"
              value={text}
              onChange={(e) => {
                setText(e.target.value.slice(0, MAX_LEN));
                setResult(null);
                setError(null);
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void doTranslate();
                }
              }}
              placeholder="输入、粘贴或从书里选一段要翻译的文字…"
              spellCheck={false}
              rows={5}
              aria-label="要翻译的原文"
            />
            <div className="xl-input-foot">
              <span className="xl-count">
                {from === 'auto' && detected && text.trim()
                  ? `识别为 ${langName(detected.code)}${detected.confident ? '' : '（把握不大，可手动选）'}`
                  : `${text.length} / ${MAX_LEN}`}
              </span>
              <div className="xl-input-actions">
                <button type="button" onClick={() => void swapText()} title="读取剪贴板里的文字">
                  粘贴
                </button>
                {text && (
                  <button
                    type="button"
                    onClick={() => {
                      setText('');
                      setResult(null);
                      setError(null);
                      setDetected(null);
                    }}
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="xl-primary xl-primary--wide"
            onClick={() => void doTranslate()}
            disabled={busy || !text.trim()}
            title="翻译（Ctrl+Enter）"
          >
            {busy ? (
              <>
                <span className="xl-spin" aria-hidden />
                {phase === 'loading' ? '正在加载离线模型…' : '正在翻译…'}
              </>
            ) : (
              <>
                <Icon name="translate" size={16} />
                翻译成{langName(to)}
              </>
            )}
          </button>

          {busy && phase === 'loading' && (
            <p className="xl-hint">首次翻译要把模型载入内存，大约需要几秒；之后都会快很多。</p>
          )}
          {busy && phase === 'translate' && progress && progress.total > 1 && (
            <p className="xl-hint">
              正在翻译第 {progress.done + 1} / {progress.total} 段…
            </p>
          )}

          {error && (
            <div className="xl-error-box">
              <p>{error}</p>
            </div>
          )}

          {/* 译文 */}
          <AnimatePresence mode="wait">
            {busy && !result && (
              <motion.div
                key="sk"
                className="xl-result xl-result--sk"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div className="xl-result-head">
                  <span className="dict-label">译文</span>
                </div>
                <div className="xl-skeleton" aria-label="翻译中">
                  <span />
                  <span />
                  <span />
                </div>
              </motion.div>
            )}
            {result && !busy && (
              <motion.div
                key="result"
                className="xl-result"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
              >
                <div className="xl-result-head">
                  <span className="dict-label">译文</span>
                  <span className="xl-result-meta">
                    {langName(result.from)} → {langName(result.to)}
                    {result.cached
                      ? ' · 缓存'
                      : result.elapsedMs > 0
                        ? ` · ${(result.elapsedMs / 1000).toFixed(1)} 秒`
                        : ''}
                  </span>
                  <button type="button" className="xl-copy" onClick={copyResult} title="复制译文">
                    <Icon name="note" size={13} />
                    复制
                  </button>
                </div>
                <p className="xl-result-text">{result.text}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {!result && !busy && !error && (
            <p className="xl-empty">
              从书里划选文字点「翻译」，或点段落操作坞的「翻译」；也可以直接在上面输入 / 粘贴。
            </p>
          )}
        </>
      )}
    </Sheet>
  );
}
