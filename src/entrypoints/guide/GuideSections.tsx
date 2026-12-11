import React from 'react';
import {
  ArrowRight,
  BookOpenText,
  Fire,
  Headphones,
  Keyboard,
  Microphone,
  ShieldCheck,
  Sparkle,
  SpeakerHigh,
  Trophy,
  YoutubeLogo,
} from '@phosphor-icons/react';
import type { UiLocale } from '../../core/types';

export const resolveGuideAsset = (filename: string): string => {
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

export const BiCopy: React.FC<BiCopyProps> = ({ locale, zh, en, inline = false, className }) => {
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

const SCENARIOS = [
  {
    num: '01',
    img: '01-active-practice.png',
    icon: YoutubeLogo,
    accent: 'var(--accent-primary-ink)',
    titleZh: 'YouTube / B站 / Netflix 与网页统一歌词流跟读',
    titleEn: 'Unified Lyric Focus Stream for Video & Web Articles',
    bullets: [
      {
        zh: '打开带字幕的 YouTube / B站 / Netflix 播放页或任意网页文章，按 Alt+Shift+S 打开侧边栏一键载入；在网页划词 3–1400 字也会浮现薄荷绿 Q 弹 Shadow 气泡。',
        en: 'Open a captioned YouTube / Bilibili / Netflix watch page or any web article and press Alt+Shift+S to load — or highlight 3–1400 chars anywhere for the floating mint Shadow pill.',
      },
      {
        zh: '采用 Apple Music 歌词流卡片布局：当前句高亮居中、上下文柔退 55% 透明度，随时可点任意句跳转，左上角「←」随时退回首页，右上角刷新键一键切换载入当前标签页。',
        en: 'Apple Music-style focus stream lifts the active sentence while context lines recede softly; use top-left Back to return Home or the reload button to capture a new tab in 1 click.',
      },
      {
        zh: '底部悬浮 Q 弹操控坞支持「复述 / 同步跟读」、倍速（0.7x–1.3x）、循环（1x/2x/∞）、盲听遮罩 (B) 与自动切句，键盘快捷键全程零延迟。',
        en: 'The floating Q-Bounce control dock puts Listen/Sync mode, speed (0.7x–1.3x), loop, Blind mask (B), and Auto-advance at your fingertips with zero-latency shortcuts.',
      },
    ],
  },
  {
    num: '02',
    img: '02-compare-score.png',
    icon: Trophy,
    accent: 'var(--accent-highlight-ink)',
    titleZh: '实时打分、洛洛阶梯激励与 AB 波形对比',
    titleEn: 'Instant Word Diff, Lolo Celebration & A/B Waveforms',
    bullets: [
      {
        zh: '按 Space（或按住 Shift+Space 按住说话）完成跟读后，立即展示逐词语义高亮（绿准确 / 黄近似 / 红漏读）以及原声与自录双轨波形，按 A 连续交错播放 A → B 对比。',
        en: 'Press Space (or hold Shift+Space) to shadow and immediately see semantic word diffs (green/amber/red) alongside Original vs. Your Voice waveforms — press A for sequential A → B playback.',
      },
      {
        zh: 'Q 版伙伴「洛洛」会根据得分实时反馈：高分档弹出星星眼欢呼与和弦音效，重试档手持珊瑚麦暖心打气；漏读/近似实词会自动降噪记入错词本，点击任意词还能查音或手工收录。',
        en: 'Chibi buddy Lolo celebrates high scores with starry-eyed hops and cheers you on during retries, while missed content words are auto-captured into your Mistake Notebook.',
      },
    ],
  },
  {
    num: '03',
    img: '05-checkin-rewards.png',
    icon: Fire,
    accent: 'var(--accent-record)',
    titleZh: '每日连胜打卡、同伴排行榜与兑换免费 Pro',
    titleEn: 'Daily Streak Check-In, Leaderboard & Free Pro Time',
    bullets: [
      {
        zh: '点击顶部火焰徽章或首页洛洛互动卡片打开「每日打卡与积分兑换」：7 天日历记录连胜，每日签到（或完成首句跟读）立得 +10 积分，并实时展示今日坚持打卡人数与连胜/积分排行榜。',
        en: "Tap the header Flame or Lolo's Home card to open the Check-In Hub: track your 7-day streak calendar, claim +10 daily check-in points, and see live daily check-in counts plus Streak & Points leaderboards.",
      },
      {
        zh: '每开口跟读 1 句得 +5 积分（80%+ 高分额外 +3 分，每日上限 100 分），完成每日 5 句目标再开 +20 积分宝箱，3 / 7 / 14 / 30 天连胜更有额外里程碑奖励。',
        en: 'Earn +5 pts per spoken sentence (+3 bonus at 80%+, up to 100/day), open a +20 pts chest at 5 sentences, and unlock 3/7/14/30-day streak milestone bonuses.',
      },
      {
        zh: '积分可直接兑换免费 Pro 时长（60 分换 1 天 / 150 分换 3 天 / 300 分换 7 天），也可 80 分兑换「连卡保护冻卡」（漏练 1 天自动冰封护航，保住连胜不断档）。',
        en: 'Redeem points directly for free Pro days (60 pts = 1d, 150 pts = 3d, 300 pts = 7d) or grab a Streak Freeze (80 pts) to auto-protect your streak if you miss a day.',
      },
    ],
  },
  {
    num: '04',
    img: '03-queue-vault.png',
    icon: BookOpenText,
    accent: 'var(--semantic-correct)',
    titleZh: '多语种错词本、难句收藏与断点续练',
    titleEn: 'Multilingual Mistake Notebook, Vault & Queue Resume',
    bullets: [
      {
        zh: '「词本」支持 EN / ZH / JA 多语种筛选与顽固词标注，清晰记录每个词常被读成什么、原句高亮语境及连续读对进度，支持「单词速刷」「语境消错复练」与一键 TSV 导出（适配 Anki）。',
        en: 'Filter mistakes across EN / ZH / JA with recurring-miss badges, "often heard as" hints, highlighted context sentences, Word/Context drills, and 1-click TSV export for Anki.',
      },
      {
        zh: '「队列」展示整段视频或文章句表并按 URL 自动记忆进度；点星收藏的难句会与你的录音一同存入本地 IndexedDB，登录后支持跨设备云同步。',
        en: 'Queue searches and jumps across every sentence with per-URL resume; starred sentences save alongside your recordings locally and sync across devices when signed in.',
      },
    ],
  },
  {
    num: '05',
    img: '04-settings-tts.png',
    icon: SpeakerHigh,
    accent: 'var(--accent-primary)',
    titleZh: '奶油薄荷 / 暖阳杏桃双配色、云端额度与分层语音',
    titleEn: 'Dual Healing Palettes, Cloud Quota & Layered Speech',
    bullets: [
      {
        zh: '内置「奶油薄荷」与「暖阳杏桃」两套治愈系主题（均配套深色模式），并可随时切换「中文 / EN / 中英」三语界面与查看实时云端 TTS/ASR 额度。',
        en: 'Switch between Cream Mint and Warm Apricot palettes (both with Dark Mode), toggle 中文 / EN / Bilingual UI, and monitor Cloud TTS/ASR quota in real time.',
      },
      {
        zh: '零配置即可使用免费浏览器语音或 7 天免绑卡 Shadolo Cloud 试用，也完整支持 BYOK 硅基流动、Google Cloud、Gemini、Azure、ElevenLabs 或本地语音接口。',
        en: 'Start zero-config with Browser Voice or the no-card 7-day Shadolo Cloud trial, or connect BYOK Google Cloud, Gemini, Azure, ElevenLabs, or OpenAI-compatible local TTS/ASR.',
      },
    ],
  },
] as const;

const SHORTCUTS = [
  { key: 'Space', zh: '开始录音 / 停止录音 / 重录', en: 'Record / Stop / Retry' },
  { key: 'Shift + Space', zh: '按住说话（松手自动对比）', en: 'Hold for Push-to-Talk (release to compare)' },
  { key: 'R', zh: '重播当前原声 / TTS', en: 'Replay original audio' },
  { key: 'A', zh: '原声 → 自录连续 AB 对比', en: 'Play A → B sequential compare' },
  { key: 'B', zh: '开关盲听文字遮罩', en: 'Toggle Blind Listen text mask' },
  { key: 'N / P', zh: '下一句 / 上一句', en: 'Next / Previous sentence' },
  { key: 'Alt + Shift + S', zh: '全局打开 Shadolo 侧边栏', en: 'Open Shadolo Side Panel globally' },
] as const;

export const GuideWorkflowSection: React.FC<{ locale: UiLocale }> = ({ locale }) => (
  <section className="space-y-4">
    <h2 className="text-[19px] font-extrabold tracking-tight">
      <BiCopy locale={locale} zh="三步闭环：从开口跟读到免费 Pro" en="How It Works: Shadow, Score & Earn Pro" inline />
    </h2>
    <div className="grid gap-3 md:grid-cols-3">
      <div className="q-card space-y-2 p-4">
        <div className="flex items-center gap-2 text-[13.5px] font-bold">
          <YoutubeLogo className="h-4 w-4" weight="duotone" style={{ color: '#FF4D4F' }} />
          <BiCopy locale={locale} zh="1 · 视频与网页双源载入" en="1 · Video & Web Sources" inline />
        </div>
        <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          <BiCopy
            locale={locale}
            zh="YouTube / B站 / Netflix 毫秒级字幕直切原声；网页划词或整篇正文先用云端/BYOK TTS 合成语音并缓存到本地。"
            en="Slices native YouTube, Bilibili & Netflix captions directly, or synthesizes and caches natural TTS audio for any highlighted text or article."
          />
        </p>
      </div>

      <div className="q-card space-y-2 p-4">
        <div className="flex items-center gap-2 text-[13.5px] font-bold">
          <Headphones className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
          <BiCopy locale={locale} zh="2 · 歌词流跟读与 AB 打分" en="2 · Lyric Loop & A/B Diff" inline />
        </div>
        <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          <BiCopy
            locale={locale}
            zh="倍速、盲听、单句循环 → 录音跟读 → 洛洛实时评分激励与 AB 波形对比 → 漏读实词自动进入错词本。"
            en="Speed, blind mask & loop → record → instant Lolo score celebration & A/B waveforms → auto-capture missed words into your Mistake Notebook."
          />
        </p>
      </div>

      <div className="q-card-focus space-y-2 p-4" style={{ borderWidth: '1.5px' }}>
        <div className="flex items-center gap-2 text-[13.5px] font-bold">
          <Sparkle className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-highlight)' }} />
          <BiCopy locale={locale} zh="3 · 打卡攒积分换 Pro 时长" en="3 · Check-In for Free Pro" inline />
        </div>
        <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          <BiCopy
            locale={locale}
            zh="每日打卡 +10 分、跟读每句 +5~8 分、达成 5 句目标开 +20 分宝箱，攒满 60 分即可兑换免费 Pro 时长或连卡冻卡。"
            en="Earn +10 for daily check-in, +5–8 per spoken line, and +20 for your 5-sentence goal chest — redeem 60+ pts for free Pro days or Streak Freezes."
          />
        </p>
      </div>
    </div>
  </section>
);

export const GuideScenariosSection: React.FC<{ locale: UiLocale }> = ({ locale }) => (
  <section className="space-y-6">
    <h2 className="text-[19px] font-extrabold tracking-tight">
      <BiCopy locale={locale} zh="五大核心场景图文教程" en="Step-by-Step Illustrated Guide" inline />
    </h2>

    <div className="space-y-5">
      {SCENARIOS.map((sc) => {
        const Icon = sc.icon;
        return (
          <article
            key={sc.num}
            className="q-card grid items-center gap-6 p-5 md:grid-cols-[1fr_290px]"
          >
            <div className="space-y-3.5">
              <div className="flex items-center gap-2.5">
                <span
                  className="font-mono-tabular inline-flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-bold"
                  style={{ backgroundColor: 'var(--bg-subtle)', color: sc.accent }}
                >
                  {sc.num}
                </span>
                <Icon className="h-5 w-5 shrink-0" weight="duotone" style={{ color: sc.accent }} />
                <h3 className="text-[16.5px] font-bold tracking-tight">
                  <BiCopy locale={locale} zh={sc.titleZh} en={sc.titleEn} inline />
                </h3>
              </div>

              <ul className="space-y-2.5 text-[13.5px] leading-relaxed">
                {sc.bullets.map((b, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0" weight="bold" style={{ color: 'var(--text-muted)' }} />
                    <BiCopy locale={locale} zh={b.zh} en={b.en} />
                  </li>
                ))}
              </ul>
            </div>

            <div className="mx-auto w-full max-w-[280px]">
              <img
                src={resolveGuideAsset(sc.img)}
                alt={sc.titleEn}
                className="w-full rounded-2xl border shadow-sm"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </div>
          </article>
        );
      })}
    </div>
  </section>
);

export const GuideShortcutsAndPrivacy: React.FC<{ locale: UiLocale }> = ({ locale }) => (
  <>
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <Keyboard className="h-5 w-5" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
        <h2 className="text-[19px] font-extrabold tracking-tight">
          <BiCopy locale={locale} zh="全键盘无打扰快捷键" en="Zero-Latency Keyboard Shortcuts" inline />
        </h2>
      </div>

      <div className="q-card grid gap-2.5 p-4 sm:grid-cols-2">
        {SHORTCUTS.map((sc) => (
          <div
            key={sc.key}
            className="flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
          >
            <span className="text-[13px] font-medium">
              <BiCopy locale={locale} zh={sc.zh} en={sc.en} inline />
            </span>
            <span className="keycap shrink-0 px-2 py-0.5 text-[11px]">{sc.key}</span>
          </div>
        ))}
      </div>
    </section>

    <section className="grid gap-4 md:grid-cols-2">
      <div className="q-card space-y-2 p-5">
        <div className="flex items-center gap-2 text-[14.5px] font-bold">
          <ShieldCheck className="h-5 w-5" weight="duotone" style={{ color: 'var(--semantic-correct)' }} />
          <BiCopy locale={locale} zh="隐私优先设计" en="Privacy-First Design" inline />
        </div>
        <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          <BiCopy
            locale={locale}
            zh="支持完全离线免费模式，语音识别优先走 Chrome 本地设备端语言包，所有录音、TTS 音频缓存与难句本均存储在你本机的 IndexedDB 中。"
            en="Supports full offline free mode, prefers Chrome on-device speech recognition, and keeps recordings, TTS cache, and Vault in local IndexedDB."
          />
        </p>
      </div>

      <div className="q-card space-y-2 p-5">
        <div className="flex items-center gap-2 text-[14.5px] font-bold">
          <Microphone className="h-5 w-5" weight="duotone" style={{ color: 'var(--accent-record)' }} />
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
  </>
);
