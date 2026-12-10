import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FileText,
  Headphones,
  Keyboard,
  Mic,
  ShieldCheck,
  Sparkles,
  Volume2,
  Youtube,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type ThemePreference,
  type UiLocale,
  type UserSettings,
} from '../../core/types';
import { loadSettings, onSettingsChanged, saveSettings } from '../../storage/settings';

const resolveGuideAsset = (filename: string): string => {
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(`/guide/${filename}`);
  }
  return `/guide/${filename}`;
};

interface BiCopyProps {
  locale: UiLocale;
  zh: React.ReactNode;
  en: React.ReactNode;
  inline?: boolean;
  className?: string;
}

const BiCopy: React.FC<BiCopyProps> = ({ locale, zh, en, inline = false, className }) => {
  if (locale === 'zh') return <span className={className}>{zh}</span>;
  if (locale === 'en') return <span className={className}>{en}</span>;
  if (inline) {
    return (
      <span className={className}>
        {zh}{' '}
        <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>· {en}</span>
      </span>
    );
  }
  return (
    <span className={`block space-y-1 ${className ?? ''}`}>
      <span className="block">{zh}</span>
      <span className="block text-[0.92em]" style={{ color: 'var(--text-secondary)' }}>
        {en}
      </span>
    </span>
  );
};

export const GuideApp: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    void loadSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (settings.theme === 'dark') {
        root.dataset.theme = 'dark';
      } else if (settings.theme === 'light') {
        root.dataset.theme = 'light';
      } else {
        root.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
      }
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  const setLocale = (uiLocale: UiLocale) => {
    const next = { ...settings, uiLocale };
    setSettings(next);
    void saveSettings(next);
  };

  const setTheme = (theme: ThemePreference) => {
    const next = { ...settings, theme };
    setSettings(next);
    void saveSettings(next);
  };

  const locale = settings.uiLocale;

  const scenarios = [
    {
      num: '01',
      img: '01-active-practice.png',
      icon: Youtube,
      accent: 'var(--accent-record)',
      titleZh: 'YouTube & Netflix 视频原声逐句跟读',
      titleEn: 'Native YouTube & Netflix Sentence-by-Sentence Shadowing',
      bullets: [
        {
          zh: '打开任意带字幕的 YouTube 或 Netflix 视频（从首页点进剧集免刷新直读），点击工具栏 Shadolo 图标（或按 Alt+Shift+S）打开侧边栏，再点载入按钮。',
          en: 'Open any captioned YouTube or Netflix video (navigating from Netflix browse captures subtitles automatically), press Alt+Shift+S, then click Load.',
        },
        {
          zh: '毫秒级字幕（YouTube json3 / 转写文稿、Netflix TTML & WebVTT）自动切句并清洗音效噪音与日语振假名，句尾精准暂停，广告期间自动静默等待。',
          en: 'Millisecond captions (YouTube json3/transcript, Netflix TTML & WebVTT) strip sound cues & ruby furigana, pause cleanly at sentence end, and wait during ads.',
        },
        {
          zh: '支持「听完复述」与「同步影子跟读（Sync Shadow）」双模式，随时切换字幕轨（含 CC）、盲听遮罩 (B)、倍速 (0.7x–1.3x) 与单句循环。',
          en: 'Switch between Listen & Repeat and Sync Shadow, with caption track switching (including CC), Blind Listen mask (B), speed (0.7x–1.3x), and sentence loops.',
        },
      ],
    },
    {
      num: '02',
      img: '02-compare-score.png',
      icon: FileText,
      accent: 'var(--accent-source)',
      titleZh: '任意网页划词 / 整篇文章 → 先合成语音 → AB 对比',
      titleEn: 'Any Web Selection or Full Article → TTS Synthesis → A/B Compare',
      bullets: [
        {
          zh: '在任意网页划选 3–1400 字，选区上方浮现极简 Shadow 气泡；点击即发送至侧边栏，自动先合成语音再进入同一套跟读闭环。',
          en: 'Highlight 3–1400 characters on any webpage and click the floating Shadow pill to synthesize audio and start shadowing immediately.',
        },
        {
          zh: '在新闻/博客页面右键选择 Extract Article to Shadolo，自动用 Readability 提取纯净正文并按中/英/日标点智能分句。',
          en: 'Right-click any article and choose Extract Article to Shadolo to extract clean prose via Readability and split sentences automatically.',
        },
        {
          zh: '跟读结束后展示原声（蓝）与自录（红）双轨波形，按 A 连续交错播放 A → B 对比，并支持中/日/韩/欧/英多语种逐词语义高亮打分。',
          en: 'Review dual-track Original (Cobalt) vs. Your Voice (Vermilion) waveforms, press A for sequential A → B playback, and inspect multilingual word diffs.',
        },
      ],
    },
    {
      num: '03',
      img: '03-queue-vault.png',
      icon: BookOpen,
      accent: 'var(--semantic-correct)',
      titleZh: 'Queue 断点续练与 Vault 难句收藏本',
      titleEn: 'Queue Resume & Vault Hard-Sentence Drills',
      bullets: [
        {
          zh: 'Queue 标签展示当前视频或文章的完整句表，支持搜索与点击跳句；练习进度按页面 URL 自动保存到本地 IndexedDB，下次打开自动续练。',
          en: 'Browse or search every sentence in Queue; progress persists per URL in local IndexedDB so long videos and articles resume where you left off.',
        },
        {
          zh: '练习中点击右上角书签即可收藏难句与你的自录音频，Vault 支持按 EN / ZH / JA 筛选，并可一键 Drill All Saved 集中攻克。',
          en: 'Bookmark tricky lines with your recordings into Vault, filter by EN / ZH / JA, and click Drill All Saved for focused review sessions.',
        },
      ],
    },
    {
      num: '04',
      img: '04-settings-tts.png',
      icon: Volume2,
      accent: 'var(--semantic-close)',
      titleZh: '分层 TTS 语音引擎与本地隐私设置',
      titleEn: 'Layered TTS Engines & Local Privacy Controls',
      bullets: [
        {
          zh: '默认零配置走浏览器自带语音（开箱即用）；填好 BYOK 密钥即可解锁 OpenAI / 兼容本地接口（如 Kokoro、Qwen-TTS、MiMo 代理）/ Azure / ElevenLabs 真实音频波形与 IndexedDB 缓存。',
          en: 'Works zero-config with Browser Built-in speech, or unlock real waveforms and IndexedDB caching with OpenAI / Compatible (local Kokoro, Qwen-TTS, MiMo), Azure, or ElevenLabs.',
        },
        {
          zh: '在设置页一键切换「中文 / EN / 中英」三种界面模式，并可用 Test Voice 实测接口延迟和音色。',
          en: 'Switch between 中文 / EN / Bilingual interface modes anytime, and verify your TTS endpoint latency with Test Voice.',
        },
      ],
    },
  ];

  const shortcuts = [
    { key: 'Space', zh: '开始录音 / 停止录音 / 重录', en: 'Record / Stop / Retry' },
    { key: 'Shift + Space', zh: '按住说话（松手自动对比）', en: 'Hold for Push-to-Talk (release to compare)' },
    { key: 'R', zh: '重播当前原声 / TTS', en: 'Replay original audio' },
    { key: 'A', zh: '原声 → 自录连续 AB 对比', en: 'Play A → B sequential compare' },
    { key: 'B', zh: '开关盲听文字遮罩', en: 'Toggle Blind Listen text mask' },
    { key: 'N / P', zh: '下一句 / 上一句', en: 'Next / Previous sentence' },
    { key: 'Alt + Shift + S', zh: '全局打开 Shadolo 侧边栏', en: 'Open Shadolo Side Panel globally' },
  ];

  return (
    <div className="min-h-[100dvh]" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      {/* Sticky Studio Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 92%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-5">
          <div className="flex items-center gap-2.5">
            <svg
              className="h-5 w-5"
              style={{ color: 'var(--accent-source)' }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
            </svg>
            <span className="text-[16px] font-semibold tracking-tight">Shadolo</span>
            <span
              className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <BiCopy locale={locale} zh="内置使用指南" en="Built-in Guide" inline />
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Instant zh / en / bilingual switcher */}
            <div
              className="inline-flex rounded-full border p-0.5 text-[12px] font-medium"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
              role="group"
              aria-label="Interface language mode"
            >
              {(
                [
                  { id: 'zh', label: '中文' },
                  { id: 'en', label: 'EN' },
                  { id: 'bilingual', label: '中英' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLocale(opt.id)}
                  className="tactile-btn rounded-full px-2.5 py-1"
                  style={{
                    backgroundColor: locale === opt.id ? 'var(--bg-surface)' : 'transparent',
                    color: locale === opt.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Theme toggle */}
            <div
              className="hidden rounded-full border p-0.5 text-[11.5px] font-medium sm:inline-flex"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
            >
              {(['system', 'light', 'dark'] as ThemePreference[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTheme(mode)}
                  className="rounded-full px-2 py-1 capitalize"
                  style={{
                    backgroundColor: settings.theme === mode ? 'var(--bg-surface)' : 'transparent',
                    color: settings.theme === mode ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-12 px-5 py-10">
        {/* Hero Section */}
        <section className="space-y-6">
          <div className="max-w-3xl space-y-3">
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] sm:text-[34px]">
              <BiCopy
                locale={locale}
                zh="把任意 YouTube / Netflix 视频或网页文章，变成你的影子跟读工作室"
                en="Turn any YouTube or Netflix video or web article into one calm shadowing studio"
              />
            </h1>
            <p className="text-[15px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <BiCopy
                locale={locale}
                zh="有音视频时直接切片原声跟读；没有音频时先自动合成自然语音并缓存在本地，再进入完全一致的「听原声 → 录音跟读 → AB 波形对比与多语言逐词打分」闭环。"
                en="Shadow native video audio directly when media exists, or synthesize & cache natural TTS speech automatically for text articles — all inside one keyboard-first Side Panel loop."
              />
            </p>
          </div>

          <div
            className="overflow-hidden rounded-2xl border p-2 shadow-sm"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <img
              src={resolveGuideAsset('hero-showcase.png')}
              alt="Shadolo 4-screen Acoustic Studio preview"
              className="w-full rounded-xl"
            />
          </div>
        </section>

        {/* Unified Workflow Diagram */}
        <section className="space-y-4">
          <h2 className="text-[19px] font-semibold tracking-tight">
            <BiCopy locale={locale} zh="工作原理：双源统一闭环" en="How It Works: One Unified Loop" inline />
          </h2>
          <div className="grid gap-3 md:grid-cols-3">
            <div
              className="rounded-xl border p-4 space-y-2"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2 text-[13px] font-semibold">
                <Youtube className="h-4 w-4" style={{ color: 'var(--accent-record)' }} />
                <BiCopy locale={locale} zh="1A · 有音视频源" en="1A · Native Media" inline />
              </div>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                <BiCopy
                  locale={locale}
                  zh="YouTube & Netflix 毫秒级字幕直读，直接切片原声播放并精确在句尾暂停，无需重复合成。"
                  en="Reads millisecond YouTube & Netflix captions and slices original video audio directly with frame-accurate pauses."
                />
              </p>
            </div>

            <div
              className="rounded-xl border p-4 space-y-2"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2 text-[13px] font-semibold">
                <Sparkles className="h-4 w-4" style={{ color: 'var(--accent-source)' }} />
                <BiCopy locale={locale} zh="1B · 无音频纯文本" en="1B · Text Articles" inline />
              </div>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                <BiCopy
                  locale={locale}
                  zh="划词或提取整篇正文后，先用 BYOK TTS（或免费浏览器语音）制成音频并缓存到 IndexedDB。"
                  en="Highlights or Readability extracts synthesize speech first via BYOK TTS (cached in IndexedDB) or built-in voice."
                />
              </p>
            </div>

            <div
              className="rounded-xl border p-4 space-y-2"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--accent-source)' }}
            >
              <div className="flex items-center gap-2 text-[13px] font-semibold">
                <Headphones className="h-4 w-4" style={{ color: 'var(--semantic-correct)' }} />
                <BiCopy locale={locale} zh="2 · 同一套跟读闭环" en="2 · Unified Studio Loop" inline />
              </div>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                <BiCopy
                  locale={locale}
                  zh="统一进入倍速/盲听/循环 → 录音 → 原声/自录 AB 对比 → 多语言逐词打分 → 收藏复练。"
                  en="Both enter the exact same loop: Speed/Blind/Loop → Record → A/B Waveform Compare → Word Diff → Vault."
                />
              </p>
            </div>
          </div>
        </section>

        {/* 4 Illustrated Scenarios */}
        <section className="space-y-6">
          <h2 className="text-[19px] font-semibold tracking-tight">
            <BiCopy locale={locale} zh="四大核心场景图文教程" en="Step-by-Step Illustrated Guide" inline />
          </h2>

          <div className="space-y-5">
            {scenarios.map((sc) => {
              const Icon = sc.icon;
              return (
                <article
                  key={sc.num}
                  className="grid items-center gap-6 rounded-2xl border p-5 md:grid-cols-[1fr_290px]"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="font-mono-tabular inline-flex h-7 w-7 items-center justify-center rounded-lg text-[12px] font-semibold"
                        style={{ backgroundColor: 'var(--bg-subtle)', color: sc.accent }}
                      >
                        {sc.num}
                      </span>
                      <Icon className="h-4 w-4 shrink-0" style={{ color: sc.accent }} />
                      <h3 className="text-[16.5px] font-semibold tracking-tight">
                        <BiCopy locale={locale} zh={sc.titleZh} en={sc.titleEn} inline />
                      </h3>
                    </div>

                    <ul className="space-y-2.5 text-[13.5px] leading-relaxed">
                      {sc.bullets.map((b, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <ArrowRight
                            className="mt-1 h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          />
                          <BiCopy locale={locale} zh={b.zh} en={b.en} />
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mx-auto w-full max-w-[280px]">
                    <img
                      src={resolveGuideAsset(sc.img)}
                      alt={sc.titleEn}
                      className="w-full rounded-xl border shadow-sm"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Keyboard Shortcuts */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-5 w-5" style={{ color: 'var(--accent-source)' }} />
            <h2 className="text-[19px] font-semibold tracking-tight">
              <BiCopy locale={locale} zh="全键盘无打扰快捷键" en="Zero-Latency Keyboard Shortcuts" inline />
            </h2>
          </div>

          <div
            className="grid gap-2.5 rounded-2xl border p-4 sm:grid-cols-2"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            {shortcuts.map((sc) => (
              <div
                key={sc.key}
                className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
              >
                <span className="text-[13px]">
                  <BiCopy locale={locale} zh={sc.zh} en={sc.en} inline />
                </span>
                <span className="keycap shrink-0 px-2 py-0.5 text-[11px]">{sc.key}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Privacy & Local Tips */}
        <section className="grid gap-4 md:grid-cols-2">
          <div
            className="space-y-2 rounded-2xl border p-5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 text-[14.5px] font-semibold">
              <ShieldCheck className="h-4 w-4" style={{ color: 'var(--semantic-correct)' }} />
              <BiCopy locale={locale} zh="零后端隐私承诺" en="Zero-Backend Privacy" inline />
            </div>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <BiCopy
                locale={locale}
                zh="无账号、无遥测服务器。语音识别优先走 Chrome 本地设备端语言包，所有录音、TTS 音频缓存与难句本均存储在你本机的 IndexedDB 中。"
                en="No accounts, no tracking backend. Prefers Chrome on-device speech recognition, keeping recordings, TTS cache, and Vault strictly in local IndexedDB."
              />
            </p>
          </div>

          <div
            className="space-y-2 rounded-2xl border p-5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 text-[14.5px] font-semibold">
              <Mic className="h-4 w-4" style={{ color: 'var(--accent-record)' }} />
              <BiCopy locale={locale} zh="一次授权，全站通用" en="Grant Mic Permission Once" inline />
            </div>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <BiCopy
                locale={locale}
                zh="因为录音运行在独立的 Side Panel 扩展源内，首次允许麦克风后，后续切换任何视频或文章网站都不必反复弹窗授权。首次安装后若网页已在打开状态，请刷新一次目标网页。"
                en="Recording runs inside the extension Side Panel origin — grant microphone access once and practice across any website without repeated prompts. Refresh already-open tabs once after install."
              />
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};
