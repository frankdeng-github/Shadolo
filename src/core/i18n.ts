import type { UiLocale } from './types';

export interface BilingualEntry {
  zh: string;
  en: string;
  /** Optional tighter bilingual format for narrow buttons/tabs */
  bi?: string;
}

export const UI_STRINGS = {
  // Navigation & Header
  tabPractice: { zh: '练习', en: 'Practice', bi: '练习' },
  tabQueue: { zh: '队列', en: 'Queue', bi: '队列' },
  tabVault: { zh: '词本', en: 'Vault', bi: '词本' },
  dailyFlameLabel: { zh: '今日已跟读', en: 'Shadowed today', bi: '今日跟读' },
  dailyStreakUnit: { zh: '天连卡', en: 'd streak', bi: '天连卡' },
  sentenceCountUnit: { zh: '句', en: 'lines', bi: '句' },
  openGuide: { zh: '使用文档', en: 'User Guide', bi: '使用文档 · Guide' },
  openSettings: { zh: '设置', en: 'Settings', bi: '设置 · Settings' },
  backToPractice: { zh: '返回练习', en: 'Back to practice', bi: '返回 · Back' },
  backToHome: { zh: '返回首页 / 切换素材', en: 'Back to Home / Switch source', bi: '返回首页 · Back to Home' },
  reloadActiveTab: { zh: '重新载入当前标签页', en: 'Load current browser tab', bi: '载入当前页 · Load Tab' },

  // Empty / Welcome State
  readyTitle: { zh: '准备开始影子跟读', en: 'Ready to shadow', bi: '准备跟读 · Ready to shadow' },
  readyDesc: {
    zh: '打开任意带字幕的 YouTube / B站 / Netflix 视频、在网页划选句子，或一键提取整篇文章，进入同一套跟读闭环。',
    en: 'Open a YouTube, Bilibili, or Netflix video with subtitles, highlight any sentence on a webpage, or extract the current article into one unified shadowing loop.',
    bi: '打开带字幕 YouTube / B站 / Netflix 视频、网页划词或提取整篇文章，一键进入同一套跟读闭环。/ Open YouTube, Bilibili, Netflix, select text, or extract an article.',
  },
  loadActiveTab: {
    zh: '载入当前 YouTube / B站 / Netflix / 文章',
    en: 'Load Active YouTube / Bilibili / Netflix / Article',
    bi: '载入当前视频 / 文章 · Load Page',
  },
  loadingActiveTab: {
    zh: '正在读取当前页面字幕…',
    en: 'Loading active page…',
    bi: '正在载入当前页面… Loading…',
  },
  configureTtsBtn: {
    zh: '配置语音引擎 (OpenAI / Azure / 本地)',
    en: 'Configure TTS Voice (OpenAI / Azure / Local)',
    bi: '配置 TTS 语音 · Configure Voice',
  },
  readGuideBtn: {
    zh: '打开内置图文使用指南',
    en: 'Open Built-in Illustrated Guide',
    bi: '图文使用指南 · Built-in Guide',
  },
  quickScratchpadLabel: {
    zh: '随手粘贴练习区',
    en: 'Quick Practice Scratchpad',
    bi: '随手粘贴区 · Quick Scratchpad',
  },
  quickScratchpadPlaceholder: {
    zh: '粘贴任意英文、中文或日文句子，立即合成语音并开始跟读…',
    en: 'Paste any English, Chinese, or Japanese sentence to synthesize and shadow immediately…',
    bi: '粘贴中/英/日句子立即合成跟读… / Paste any sentence to shadow immediately…',
  },
  autoDetectHint: {
    zh: '自动识别语种并智能分句',
    en: 'Auto-detects language & splits sentences',
    bi: '自动分句 · Auto-detect & split',
  },
  shadowTextBtn: { zh: '开始跟读', en: 'Shadow Text', bi: '跟读 · Shadow' },
  welcomeFooterTip: {
    zh: '提示：在任意网页划词点击浮动 Shadow 气泡，或按住 Shift + Space 随时按住跟读。',
    en: 'Tip: Select text on any webpage and click the floating Shadow pill, or hold Shift + Space for Push-to-Talk.',
    bi: '提示：网页划词点 Shadow 气泡，或按住 Shift+Space 随时跟读 · Select text or hold Shift+Space.',
  },

  // Practice Stage
  blindMaskTooltip: { zh: '盲听遮罩 (B)', en: 'Blind Listen Mask (B)', bi: '盲听遮罩 · Blind (B)' },
  blindPillLabel: { zh: '盲听', en: 'Blind', bi: '盲听' },
  practiceWordTapHint: { zh: '点任意单词可听发音或加入错词本', en: 'Tap any word to listen or pin', bi: '点词听发音 / 记错词' },
  blindActiveHint: {
    zh: '盲听模式已开启 — 点击或按 B 显示原文',
    en: 'Blind listening active — click or press B to reveal',
    bi: '盲听中 · 点击或按 B 显字 / Press B to reveal',
  },
  saveToVault: { zh: '收藏难句到难句本', en: 'Save hard sentence to Vault', bi: '收藏难句 · Save to Vault' },
  savedInVault: { zh: '已收藏在难句本', en: 'Saved in Vault', bi: '已收藏 · Saved' },
  adPausedNotice: {
    zh: '视频广告播放中 — Shadolo 已自动暂停，广告结束后恢复。',
    en: 'Video ad playing — Shadolo paused automatically until playback resumes.',
    bi: '广告播放中已自动暂停 · Paused during video ad.',
  },
  retryBtn: { zh: '重试', en: 'Retry', bi: '重试' },
  originalDiffTitle: { zh: '原文逐词对比', en: 'Original Diff', bi: '原文对比 · Original Diff' },
  legendMatch: { zh: '准确', en: 'Match', bi: '准 Match' },
  legendClose: { zh: '近似', en: 'Close', bi: '近 Close' },
  legendMissed: { zh: '漏读', en: 'Missed', bi: '漏 Missed' },
  wordsMatched: { zh: '词匹配', en: 'words matched', bi: '词匹配 · matched' },
  audioReadyLabel: { zh: '录音已就绪，可 AB 对比', en: 'Audio comparison ready', bi: '可 AB 对比 · Ready' },
  cadenceStrong: { zh: '语流自然清晰', en: 'Strong cadence', bi: '语流清晰 · Strong cadence' },
  cadenceSolid: { zh: '节奏不错', en: 'Solid rhythm', bi: '节奏不错 · Solid rhythm' },
  cadenceRetry: { zh: '建议再练一遍', en: 'Needs another pass', bi: '再练一遍 · Try again' },

  // Tiered Acoustic Rewards & Combo
  rewardTierRetry: { zh: '再试一次', en: 'Retry', bi: 'Retry' },
  rewardTierGood: { zh: 'GOOD!', en: 'GOOD!', bi: 'GOOD!' },
  rewardTierGreat: { zh: 'GREAT!', en: 'GREAT!', bi: 'GREAT!' },
  rewardTierAwesome: { zh: 'AWESOME!', en: 'AWESOME!', bi: 'AWESOME!' },
  rewardTierPerfect: { zh: 'PERFECT!', en: 'PERFECT!', bi: 'PERFECT!' },
  rewardTierFlawless: { zh: 'UNBELIEVABLE!', en: 'UNBELIEVABLE!', bi: 'UNBELIEVABLE!' },
  rewardSubRetry: { zh: '稳住节奏再来一遍', en: 'Keep going, try once more', bi: '再试一遍 · Keep going' },
  rewardSubGood: { zh: '不错，顺利开场', en: 'Nice start', bi: '不错 · Nice start' },
  rewardSubGreat: { zh: '节奏很稳', en: 'Solid flow', bi: '很棒 · Solid flow' },
  rewardSubAwesome: { zh: '发音清晰自然', en: 'Crisp cadence', bi: '出色 · Crisp cadence' },
  rewardSubPerfect: { zh: '棚录级表现', en: 'Studio take', bi: '完美 · Studio take' },
  rewardSubUnbelievable: { zh: '满分连击，势不可挡！', en: 'Flawless studio mastery!', bi: '神级发挥 · Unstoppable!' },
  rewardComboLabel: { zh: '连击', en: 'Streak', bi: '连击' },
  rewardBestComboLabel: { zh: '最高连击', en: 'Best streak', bi: '最高连击' },
  rewardSoundMuteTooltip: {
    zh: '静音奖励语音与音效（保留视觉徽章）',
    en: 'Mute reward voice & chimes (keep visuals)',
    bi: '静音奖励语音 · Mute voice & chimes',
  },
  rewardSoundUnmuteTooltip: {
    zh: '开启奖励语音与音效',
    en: 'Unmute reward voice & chimes',
    bi: '开启奖励语音 · Enable voice & chimes',
  },
  rewardSectionLabel: { zh: '跟读语音奖励与音效', en: 'Voice Rewards & Chimes', bi: '语音奖励与音效 · Voice & SFX' },
  rewardSectionDesc: {
    zh: '按得分阶梯播报 Good / Great / Awesome / Perfect 语音与和弦，连击自动升调',
    en: 'Spoken Good / Great / Awesome / Perfect callouts + harmonic chimes with combo pitch rise',
    bi: '分档语音播报 (Good/Great/Awesome/Perfect) + 连击升调 · Voice + Chimes',
  },
  rewardModeFull: { zh: '完整', en: 'Full', bi: '完整' },
  rewardModeVisual: { zh: '仅视觉', en: 'Visual', bi: '仅视觉' },
  rewardModeOff: { zh: '关闭', en: 'Off', bi: '关闭' },
  rewardVolumeLabel: { zh: '音效音量', en: 'Chime Volume', bi: '音量 · Volume' },
  rewardVolumeSoft: { zh: '柔和', en: 'Soft', bi: '柔和' },
  rewardVolumeBalanced: { zh: '标准', en: 'Balanced', bi: '标准' },
  rewardVolumeCrisp: { zh: '清亮', en: 'Crisp', bi: '清亮' },
  rewardPreviewBtn: { zh: '试听语音奖励', en: 'Preview Voice & Chimes', bi: '试听语音 · Preview' },
  uiSfxSectionLabel: { zh: '按钮交互音效', en: 'Button Tactile Sounds', bi: '按钮交互音效 · Button SFX' },
  uiSfxSectionDesc: {
    zh: '不同按键匹配专属治愈系音色（确认、开关、录音、打卡、戳洛洛等）',
    en: 'Distinct tactile chimes for primary actions, toggles, recording, check-in, and Lolo',
    bi: '不同按键专属治愈系音色 · Distinct tactile button sounds',
  },
  uiSfxPreviewHint: { zh: '点按试听不同按键：', en: 'Tap keys to preview:', bi: '点按试听：' },
  sessionCompleteTitle: { zh: '本轮跟读完成！', en: 'Session complete!', bi: '本轮跟读完成！' },
  sessionScriptTitle: { zh: '上下文字幕与进度', en: 'Context Script & Progress', bi: '上下文进度 · Context Script' },
  sessionProgressLabel: { zh: '已练', en: 'Done', bi: '已练' },
  sessionAvgLabel: { zh: '均分', en: 'Avg', bi: '均分' },
  sessionNextUpLabel: { zh: '下一句', en: 'Next up', bi: '下句' },
  sessionCurrentTag: { zh: '当前', en: 'Now', bi: '当前' },
  trackOriginal: { zh: '原声', en: 'Original', bi: '原声 Original' },
  trackYourVoice: { zh: '你的录音', en: 'Your Voice', bi: '自录 Your Voice' },
  noAudio: { zh: '暂无录音', en: 'No audio', bi: '无录音' },
  playABSequential: {
    zh: '原声 → 自录连续对比',
    en: 'Play A → B Sequential',
    bi: '原声 → 自录对比 · Play A → B',
  },
  synthesizingTts: {
    zh: '正在合成自然语音…',
    en: 'Synthesizing natural audio…',
    bi: '合成语音中… Synthesizing…',
  },
  statusPreparing: { zh: '准备 TTS', en: 'Preparing TTS', bi: '准备中 · TTS' },
  statusRecording: { zh: '录音中', en: 'Recording', bi: '录音 · Rec' },
  statusSyncShadow: { zh: '同步影子跟读中…', en: 'Sync Shadowing…', bi: '同步跟读 · Sync…' },
  statusListening: { zh: '正在播放原声…', en: 'Listening to source…', bi: '听原声 · Listening…' },
  statusReady: { zh: '就绪', en: 'Ready', bi: '就绪 · Ready' },
  asrLocal: { zh: '本地识别', en: 'On-device ASR', bi: '本地 ASR' },
  asrCloud: { zh: '云端识别', en: 'Chrome Cloud ASR', bi: '云端 ASR' },
  asrApi: { zh: '硅基 / API 识别', en: 'API ASR (SenseVoice)', bi: 'API ASR · SenseVoice' },
  asrOff: { zh: '仅录音对比', en: 'Audio-only', bi: '仅音频' },
  asrEngineLabel: { zh: '语音识别引擎', en: 'ASR Engine', bi: '识别引擎 · ASR Engine' },
  asrEngineBrowser: { zh: '浏览器内置', en: 'Browser', bi: '浏览器' },
  asrEngineApi: { zh: '硅基 / API (免费)', en: 'SiliconFlow / API', bi: '硅基 / API' },
  reuseTtsAuth: { zh: '复用上方 TTS 密钥与地址', en: 'Reuse TTS API Key & Base URL', bi: '复用 TTS 密钥 · Reuse TTS Key' },
  sfPresetBtn: { zh: '填入硅基流动推荐预设', en: 'Fill SiliconFlow Preset', bi: '硅基流动预设 · SiliconFlow' },
  micSetupBannerTitle: {
    zh: '首次使用请先完成麦克风授权与测试',
    en: 'Grant & test your microphone first',
    bi: '请先授权并测试麦克风 · Setup Microphone',
  },
  micSetupBannerDesc: {
    zh: 'Chrome 侧边栏无法直接弹出授权框，点右侧按钮授权一次即可永久跟读录音。',
    en: 'Chrome Side Panel cannot show permission prompts directly. Grant once in a setup tab.',
    bi: '侧边栏无法弹授权框，点右侧授权一次永久直通。/ Grant once in setup tab.',
  },
  micSetupBtn: { zh: '授权并测试', en: 'Setup Mic', bi: '麦克风测试 · Setup' },
  micSettingsTitle: { zh: '麦克风设备与实测', en: 'Microphone Device & Test', bi: '麦克风测试 · Mic Test' },
  micSettingsDesc: {
    zh: '切换麦克风、观察实时音量条并试录回放',
    en: 'Pick input device, check live levels & record a test clip',
    bi: '选设备、测音量并试录回放 · Pick device & test',
  },
  voicePickerLabel: { zh: '切换朗读角色', en: 'Switch TTS Voice', bi: '朗读角色 · Voice' },
  youSaidLabel: { zh: '你刚才说', en: 'You Said', bi: '你刚才说 · You Said' },
  youreSayingLabel: { zh: '实时识别：', en: "You're saying: ", bi: '识别 · Live: ' },
  noTranscriptHint: {
    zh: '（未捕获识别文字 — 可直接播放上方你的录音做听觉对比）',
    en: '(No speech transcript captured — listen to Your Voice above)',
    bi: '（无识别文字，可直接播放上方自录音频对比 / No ASR text — play Your Voice above）',
  },
  listeningDots: { zh: '请跟读…', en: 'Listening…', bi: '请跟读 · Listening…' },
  apiAsrRecordingHint: {
    zh: '说完停顿 1.6 秒或按 Space，自动由 SenseVoice 识别打分',
    en: 'Pause 1.6s or press Space when done to transcribe with SenseVoice',
    bi: '说完停顿 1.6s 或按 Space 立即识别 · Pause or press Space to score',
  },
  stopAndScoreBtn: { zh: '停止并识别', en: 'Done & Score', bi: '停止并识别 · Done' },
  countdownPaused: {
    zh: '悬停已暂停倒计时',
    en: 'Countdown paused while reviewing',
    bi: '倒计时已暂停 · Paused',
  },
  countdownNextPrefix: { zh: '下一句倒计时', en: 'Next in', bi: '下一句 · Next' },
  hoverToPause: { zh: '悬停暂停', en: 'hover to pause', bi: '悬停暂停 · hover' },

  // Mode & Transport Dock
  modeListenRepeat: { zh: '听完复述', en: 'Listen & Repeat', bi: '听完复述' },
  modeSyncShadow: { zh: '同步跟读', en: 'Sync Shadow', bi: '同步影子' },
  autoToggle: { zh: '自动', en: 'Auto', bi: '自动' },
  btnReplay: { zh: '重听', en: 'Replay', bi: '重听' },
  btnStop: { zh: '停止', en: 'Stop', bi: '停止' },
  btnRetry: { zh: '重录', en: 'Retry', bi: '重录' },
  btnSpeak: { zh: '跟读', en: 'Speak', bi: '跟读' },
  btnCompare: { zh: '对比', en: 'Compare', bi: '对比' },
  btnNext: { zh: '下句', en: 'Next', bi: '下句' },
  pttFooterHintPrefix: { zh: '按住', en: 'Hold', bi: '按住 · Hold' },
  pttFooterHintSuffix: {
    zh: '随时按住跟读（松手即对比）',
    en: 'anywhere for Push-to-Talk',
    bi: '按住跟读 · Push-to-Talk',
  },

  // Queue & Vault
  noQueueTitle: { zh: '当前暂无句子队列', en: 'No active sentence queue', bi: '暂无队列 · No active queue' },
  noQueueDesc: {
    zh: '在练习页载入 YouTube / B站 / Netflix 视频或提取网页文章后，可在此浏览和跳转任意句子。',
    en: 'Load a YouTube, Bilibili, or Netflix video, or extract an article from the Practice tab to browse every sentence here.',
    bi: '先在练习页载入视频或文章，即可在此检索跳句。/ Load a video or article first.',
  },
  searchQueuePlaceholder: { zh: '搜索句子…', en: 'Search sentences…', bi: '搜索句子 · Search…' },
  filterVaultPlaceholder: { zh: '筛选收藏难句…', en: 'Filter sentences…', bi: '筛选 · Filter…' },
  vaultEmptyTitle: { zh: '难句本还是空的', en: 'No saved hard sentences yet', bi: '暂无收藏 · Vault is empty' },
  vaultEmptyDesc: {
    zh: '跟读时点击书签图标，即可把难句与自录音频一起存下来集中攻克。',
    en: 'Bookmark tricky sentences during practice to keep your recordings and drill them together.',
    bi: '练习时点击书签收藏难句与录音，随时集中复练。/ Bookmark tricky lines to drill later.',
  },
  savedCountUnit: { zh: '条收藏', en: 'saved', bi: '条 · saved' },
  recordingsUnit: { zh: '录音', en: 'recordings', bi: '录音 · rec' },
  drillAllSaved: { zh: '集中复练', en: 'Drill All Saved', bi: '集中复练 · Drill' },

  // Mistake Notebook (错词本)
  vaultSubWords: { zh: '错词本', en: 'Mistake Words', bi: '错词本 · Words' },
  vaultSubSentences: { zh: '难句本', en: 'Sentences', bi: '难句本 · Lines' },
  mistakeFilterDue: { zh: '待复习', en: 'Due', bi: '待复习' },
  mistakeFilterRecurring: { zh: '顽固词 2+', en: 'Recurring 2+', bi: '顽固 2+' },
  mistakeFilterMastered: { zh: '已掌握', en: 'Mastered', bi: '已掌握' },
  mistakeSearchPlaceholder: { zh: '搜索错词或原句…', en: 'Search words or context…', bi: '搜索错词 · Search…' },
  mistakeEmptyTitle: { zh: '错词本很干净', en: 'No mistake words yet', bi: '暂无错词 · All clear' },
  mistakeEmptyDesc: {
    zh: '跟读时读漏或近似的实词会自动降噪收录，也可在打分后点任意词手动加入。',
    en: 'Missed content words are auto-captured after scoring, or tap any word in Original Diff to pin it.',
    bi: '跟读漏词会自动降噪收录，也可在原文对比点词收藏。/ Auto-captured or tap any word to pin.',
  },
  mistakeTapHint: { zh: '点任意词可听音/收藏/忽略', en: 'Tap any word to hear, pin, or ignore', bi: '点词可听音/收藏/忽略 · Tap word' },
  mistakeAutoCapturedPrefix: { zh: '已自动记入错词', en: 'Auto-logged', bi: '已记错词 · Logged' },
  mistakeViewAll: { zh: '查看错词本', en: 'Open', bi: '查看' },
  mistakeSpeakWord: { zh: '听单词发音', en: 'Listen to word', bi: '听词 · Speak' },
  mistakePinAdd: { zh: '加入错词本', en: 'Add to Mistakes', bi: '加入错词本 · Pin' },
  mistakePinRemove: { zh: '移出错词本', en: 'Remove from Mistakes', bi: '移出错词本 · Remove' },
  mistakeIgnoreWord: { zh: '永久忽略（防误判）', en: 'Ignore (ASR noise)', bi: '永久忽略 · Ignore' },
  mistakeMarkMastered: { zh: '标为已掌握', en: 'Mark mastered', bi: '掌握 · Done' },
  mistakeReactivate: { zh: '重新练习', en: 'Practice again', bi: '重练 · Re-open' },
  mistakeDrillContext: { zh: '语境消错复练', en: 'Drill in Context', bi: '语境消错 · Context Drill' },
  mistakeDrillWordsOnly: { zh: '单词速刷', en: 'Words Only', bi: '单词速刷' },
  mistakeExportTsv: { zh: '复制 TSV (Anki)', en: 'Copy TSV', bi: 'TSV' },
  mistakeFocusLabel: { zh: '重点攻克错词', en: 'Focus Word', bi: '攻克错词 · Focus' },
  mistakeTranslateToggle: { zh: '中文释义', en: 'ZH Meaning', bi: '中译' },
  mistakeTranslateSentence: { zh: '翻译例句', en: 'Translate sentence', bi: '译句 · Translate' },
  mistakeHideSentenceTranslation: { zh: '收起译文', en: 'Hide translation', bi: '收起译文' },
  mistakeTranslating: { zh: '查词中…', en: 'Looking up…', bi: '查词中…' },
  mistakeSentenceTranslating: { zh: '翻译中…', en: 'Translating…', bi: '翻译中…' },
  mistakeTranslateFailed: { zh: '暂未查到释义，点此重试', en: 'Lookup unavailable · Retry', bi: '暂未查到，点此重试' },
  mistakeSentenceTranslateFailed: { zh: '翻译失败，点此重试', en: 'Translation failed · Retry', bi: '翻译失败，点此重试' },
  mistakeCaptureModeLabel: { zh: '错词自动记录方式', en: 'Mistake Auto-Capture', bi: '错词记录 · Mistake Log' },
  mistakeCaptureModeDesc: {
    zh: '自动过滤虚词和低分无效录音，连对 2 次自动毕业',
    en: 'Filters stopwords & failed takes; 2x correct streak auto-graduates',
    bi: '自动滤虚词，连对 2 次毕业 · Smart filter + 2x graduate',
  },
  mistakeModeAuto1: { zh: '1次即记', en: 'Auto (1x)', bi: '1次即记' },
  mistakeModeAuto2: { zh: '2次确认', en: 'Strict (2x)', bi: '2次确认' },
  mistakeModeManual: { zh: '仅手动', en: 'Manual', bi: '仅手动' },

  // Settings
  settingsTitle: { zh: '设置', en: 'Settings', bi: '设置 · Settings' },
  secInterfaceAndGuide: {
    zh: '界面语言与使用文档',
    en: 'Interface Language & Guide',
    bi: '界面语言与文档 · Language & Guide',
  },
  uiLocaleLabel: { zh: '界面显示模式', en: 'Display Mode', bi: '界面模式 · Mode' },
  uiLocaleDesc: {
    zh: '支持纯中文、纯英文或中英双语界面，即时生效',
    en: 'Switch between Chinese, English, or Bilingual UI instantly',
    bi: '即时切换中 / 英 / 中英三模式 · Instant switch',
  },
  localeZh: { zh: '中文', en: '中文', bi: '中文' },
  localeEn: { zh: 'EN', en: 'EN', bi: 'EN' },
  localeBi: { zh: '中英', en: 'Bilingual', bi: '中英' },
  guideCardTitle: { zh: '内置图文使用教程', en: 'Built-in Illustrated Guide', bi: '内置图文教程 · User Guide' },
  guideCardDesc: {
    zh: '离线查看视频跟读、网页划词 TTS、本地接口配置与快捷键全攻略',
    en: 'Offline walkthrough for YouTube, Bilibili, Netflix, article TTS, local proxies & shortcuts',
    bi: '离线查看完整图文用法与快捷键 · Offline walkthrough',
  },
  openBtn: { zh: '查看文档', en: 'Open Guide', bi: '查看 · Open' },
  secTts: {
    zh: '文章语音合成（TTS）',
    en: 'Speech Synthesis (Articles)',
    bi: '文章语音合成 · Speech Synthesis',
  },
  testVoiceBtn: { zh: '测试音色', en: 'Test Voice', bi: '测试 · Test Voice' },
  connectedLabel: { zh: '已连通', en: 'Connected', bi: '已连通 · OK' },
  secAsrDisplay: {
    zh: '语音识别与外观',
    en: 'Speech Recognition & Display',
    bi: '语音识别与外观 · ASR & Display',
  },
  preferLocalAsrTitle: {
    zh: '优先 Chrome 设备端语音识别',
    en: 'Prefer On-Device Recognition',
    bi: '优先本地识别 · On-Device ASR',
  },
  preferLocalAsrDesc: {
    zh: '音频留在本机处理，隐私更安心',
    en: 'Chrome Local · Voice stays on this device when available',
    bi: 'Chrome 本地处理不上传 · Voice stays local',
  },
  defaultLangLabel: { zh: '默认练习语种', en: 'Default Language', bi: '默认语种 · Lang' },
  chunkingPresetLabel: { zh: '分句节奏', en: 'Chunking Pace', bi: '分句节奏 · Chunking' },
  chunkingPresetDesc: {
    zh: '短句自动合并为自然意群，避免 2-3 词过碎或长句过载',
    en: 'Auto-coalesce short sentences into natural phonological chunks',
    bi: '短句自动合并意群，避免过碎 · Auto-merge short lines',
  },
  chunkCompact: { zh: '精听短句', en: 'Short', bi: '短句' },
  chunkBalanced: { zh: '标准连贯', en: 'Balanced', bi: '连贯' },
  chunkFlow: { zh: '长句连读', en: 'Flow', bi: '长句' },
  tailBufferLabel: { zh: '视频片尾冗余', en: 'Video Tail Buffer', bi: '片尾冗余 · Tail Pad' },
  tailBufferDesc: {
    zh: '在字幕终点后多留尾音，防止话未说完被截断（粗粒度字幕自动额外 +250ms）',
    en: 'Extra audio after sentence end to prevent cut-offs (+250ms auto on coarse captions)',
    bi: '防尾音截断（粗粒度转写自动额外 +250ms）· Anti-cutoff pad',
  },
  studioThemeLabel: { zh: '深浅外观', en: 'Appearance', bi: '深浅 · Mode' },
  studioPaletteLabel: { zh: '配色风格', en: 'Color Palette', bi: '配色风格 · Palette' },
  paletteMintName: { zh: '奶油薄荷', en: 'Cream Mint', bi: '奶油薄荷' },
  paletteMintDesc: { zh: '清爽专注', en: 'Fresh & calm', bi: '清爽专注' },
  paletteApricotName: { zh: '暖阳杏桃', en: 'Warm Apricot', bi: '暖阳杏桃' },
  paletteApricotDesc: { zh: '温暖鼓励', en: 'Warm & cozy', bi: '温暖鼓励' },
  themeSystem: { zh: '跟随', en: 'System', bi: '自动' },
  themeLight: { zh: '浅色', en: 'Light', bi: '浅色' },
  themeDark: { zh: '深色', en: 'Dark', bi: '深色' },
  secStorage: { zh: '本地存储与缓存', en: 'Local Storage & Cache', bi: '存储与缓存 · Storage' },
  clearTtsCache: { zh: '清理 TTS 缓存', en: 'Clear TTS Cache', bi: '清缓存 · Clear' },
  secShortcuts: { zh: '键盘快捷键', en: 'Keyboard Shortcuts', bi: '快捷键 · Shortcuts' },
  scRecord: { zh: '录音 / 停止 / 重录', en: 'Record / Stop / Retry', bi: '录停 · Record' },
  scPtt: { zh: '按住跟读 (PTT)', en: 'Push-to-Talk (hold)', bi: '按住 · PTT' },
  scReplay: { zh: '重播原声', en: 'Replay original', bi: '重播 · Replay' },
  scCompare: { zh: '原声/自录对比', en: 'Compare A → B', bi: '对比 · Compare' },
  scBlind: { zh: '盲听文字遮罩', en: 'Blind listen mask', bi: '盲听 · Blind' },
  scNext: { zh: '下一句', en: 'Next sentence', bi: '下句 · Next' },
} as const satisfies Record<string, BilingualEntry>;

export type UiStringKey = keyof typeof UI_STRINGS;

/**
 * Translate a UI key according to the active locale ('zh' | 'en' | 'bilingual').
 */
export function t(locale: UiLocale, key: UiStringKey): string {
  const entry: BilingualEntry = UI_STRINGS[key];
  if (locale === 'zh') return entry.zh;
  if (locale === 'en') return entry.en;
  return entry.bi ?? `${entry.zh} · ${entry.en}`;
}

/**
 * Helper for ad-hoc bilingual copy (used in the built-in Guide page).
 */
export function pickLocaleText(
  locale: UiLocale,
  zh: string,
  en: string,
  separator = ' / ',
): string {
  if (locale === 'zh') return zh;
  if (locale === 'en') return en;
  return `${zh}${separator}${en}`;
}
