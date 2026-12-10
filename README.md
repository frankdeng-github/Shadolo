<div align="center">

# Shadolo

**把任意 YouTube 视频或网页文章，一键变成安静、键盘优先的影子跟读（Shadowing）声学工作室。**

有音视频直接切原声跟读 · 无音频自动先合成语音再进入同一套跟读闭环

[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-2B5CE6?style=flat-square)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![WXT + React 19](https://img.shields.io/badge/Built%20with-WXT%20%2B%20React%2019%20%2B%20TS-191918?style=flat-square)](https://wxt.dev/)
[![Privacy First](https://img.shields.io/badge/Privacy-Zero%20Backend%20%26%20On--Device%20ASR-1E7E4C?style=flat-square)](#隐私与架构设计)
[![Multilingual](https://img.shields.io/badge/Languages-EN%20%7C%20ZH%20%7C%20JA%20%7C%20KO%20%7C%20EU-B86B11?style=flat-square)](#多语言与评分机制)

<br />

<img src="docs/images/hero-showcase.png" alt="Shadolo Acoustic Studio 4-Screen Showcase" width="100%" />

</div>

---

## 为什么做 Shadolo？

市面上的语言练习插件通常割裂在两个世界：
- **视频跟读插件**只看 YouTube，且往往缺少录音对比、倍速、全屏兼容，或对中/日/韩/欧语言评分失效；
- **网页朗读插件（TTS）**只负责“听”，没有录音、没有原声与自录 AB 对比，也无法按句子节奏循环跟读。

**Shadolo** 把两类场景统一为同一种底层单元 `ShadowUnit`，无论你在看 YouTube 视频、读英文技术博客还是精读日语文章，点一下即可进入完全一致的练习闭环：

```mermaid
flowchart LR
  YT["YouTube 视频\n(毫秒级 json3 多轨字幕)"] -->|"直接切片原声"| Loop
  Web["任意网页划词 / Readability 提取正文\n(无原始音频)"] -->|"分层 TTS 先合成音频\n(BYOK Audio Blob 缓存 / 浏览器免费兜底)"| Loop

  subgraph Loop["统一 Shadowing 闭环（Chrome Side Panel）"]
    direction LR
    P["1. 听原声\n(倍速 · 盲听 · 单句循环)"] --> R["2. 跟读录音\n(听完复述 / 同步影子 / Push-to-Talk)"]
    R --> C["3. AB 波形对比 & 多语言逐词 Diff\n(原声 vs 自录交错回放 · 收藏难句)"]
  end
```

---

## 快速安装与启用（Chrome）

### 1. 构建扩展包

需要 **Node.js >= 20** 和 **pnpm >= 9**：

```bash
git clone https://github.com/frankdeng-github/Shadolo.git
cd Shadolo
pnpm install
pnpm build
```

构建完成后，扩展产物位于 `.output/chrome-mv3/`（也可以执行 `pnpm zip` 生成可分发的压缩包）。

### 2. 加载到 Chrome

1. 在 Chrome 地址栏打开 `chrome://extensions/`。
2. 打开右上角的 **开发者模式（Developer mode）**。
3. 点击左上角 **加载已解压的扩展程序（Load unpacked）**，选择项目里的：
   ```text
   Shadolo/.output/chrome-mv3
   ```
4. 建议点击 Chrome 工具栏右侧的拼图图标，将 **Shadolo** 固定（Pin）到工具栏，方便一键呼出 Side Panel。

> [!TIP]
> **只需授权一次麦克风**：Shadolo 的录音运行在独立的 Chrome Side Panel 扩展源内，首次录音允许麦克风后，后续在任意网站、任意视频练习都不会再反复弹窗请求权限。

---

## 图文使用指南

### 场景 1：YouTube 视频原声逐句跟读

<table>
<tr>
<td width="56%" valign="top">

**操作步骤**
1. 打开任意带有字幕（人工或自动生成）的 YouTube 视频页。
2. 点击工具栏 **Shadolo 图标**（或按 `Alt+Shift+S`）打开右侧 Side Panel。
3. 点击 **Load Active YouTube / Article**，插件会读取毫秒级 `json3` 多轨字幕（自动清洗 `[Music]`、`[Applause]` 等噪音），并从当前播放时间或上次断点开始。
4. 面板顶部可直接切换字幕轨；遇到 YouTube 贴片广告时自动暂停等待，广告结束后恢复。

**两种核心跟读模式**
- **Listen & Repeat（听完复述）**：原声播到句尾由 `requestVideoFrameCallback` 精准暂停 → 自动开麦录音 → 说完静音 2 秒自动定稿进入对比。
- **Sync Shadow（同步影子跟读）**：建议戴耳机。原声开播后延迟约 `0.4s` 同步开始录音，真正训练母语语速与连读节奏。

**细节工具**
- 点击眼睛图标（或按 `B`）开启 **Blind Listen 盲听遮罩**，先盲听复述再揭晓原文。
- 底部工具栏一键循环调节倍速（`0.7x` – `1.3x`）、单句重复次数（`1x / 2x / 3x / ∞`）与 **Auto** 自动下一句开关。

</td>
<td width="44%" align="center">
<img src="docs/images/01-active-practice.png" alt="Active Practice View" width="320" />
<br /><sub>Active Practice：句卡、实时波形、麦克风真实电平与设备端 ASR 状态</sub>
</td>
</tr>
</table>

---

### 场景 2：任意网页划词 / 整篇文章 → 先合成语音 → AB 对比与打分

<table>
<tr>
<td width="56%" valign="top">

**三种纯文本入口**
1. **网页划词随手练**：在任意网页选中一段文字（3–1400 字），选区上方会自动浮现极简的 **Shadow** 胶囊气泡，点击即可发送至 Side Panel 开始合成并跟读。
2. **右键提取整篇文章**：在新闻、博客、英文文档页任意处右键 → **Extract Article to Shadolo**，自动用 `@mozilla/readability` 过滤广告侧栏并智能分句导入队列。
3. **随手粘贴区**：Side Panel 空状态自带 Quick Practice Scratchpad，粘贴任意中/英/日/欧文本立刻开练。

**录音完成后的复盘对比（Compare & Score）**
- **ORIGINAL DIFF 逐词高亮**：
  - 绿色（Match）：准确匹配
  - 琥珀色虚线下划线（Close）：近音/拼写接近
  - 朱红删除线（Missed）：漏读/误读
- **双轨波形 AB 对比**：上方蓝色为原声/TTS 波形，下方朱红为你的录音波形，按 `A` 一键 **Play A → B 连续交错对比**。
- **动态自动推进**：高分 `2.0s` / 中分 `3.2s` / 低分 `4.5s` 自动切下一句；**鼠标移入面板立即暂停倒计时**，方便细看错词。

</td>
<td width="44%" align="center">
<img src="docs/images/02-compare-score.png" alt="Compare and Score View" width="320" />
<br /><sub>Compare & Score：逐词语义 Diff、原声 vs 自录双轨 AB 波形对比</sub>
</td>
</tr>
</table>

---

### 场景 3：Queue 队列跳句 & Vault 难句收藏本

<table>
<tr>
<td width="56%" valign="top">

- **Queue（当前队列）**：
  - 预览当前视频或整篇文章的所有句子、时间戳与历史得分；
  - 支持关键词搜索，点击任意一句立刻跳转播放；
  - 进度按网页/视频 URL 自动存入本地 IndexedDB，下次重新打开自动续练。
- **Vault（难句收藏本）**：
  - 练习时点击右上角书签图标，即可连同**原句、来源信息、最近得分与你的录音**一并保存；
  - 支持按语种标签（`All / EN / ZH / JA`）与关键字筛选；
  - 点击卡片播放图标重听自录音频，或点击底部 **Drill All Saved** 将全部收藏难句一键编成专题队列集中攻克。

</td>
<td width="44%" align="center">
<img src="docs/images/03-queue-vault.png" alt="Queue and Saved Vault View" width="320" />
<br /><sub>Vault：支持 EN / JA / ZH 多语种过滤、缩略录音波形与一键集中复练</sub>
</td>
</tr>
</table>

---

### 场景 4：分层 TTS 语音引擎与设置（零配置 + BYOK）

<table>
<tr>
<td width="56%" valign="top">

无音频网页文字支持 **分层双引擎**，按需切换：

| 引擎模式 | 特点 | 适用场景 |
| --- | --- | --- |
| **Browser Built-in（默认）** | 零配置、免费、开箱即用（无真实波形导出） | 临时快速跟读 |
| **OpenAI / Compatible** | 真实 Audio Blob + 波形 + IndexedDB 缓存；支持官方 OpenAI 及任意兼容端点（如本地 Kokoro / Qwen-TTS / MiMo 代理、Groq、SiliconFlow） | **推荐主力方案** |
| **Azure Speech** | 原生 SSML 神经语音，支持多语种与地区节点 | 专业多语种音色 |
| **ElevenLabs** | Multilingual v2 高拟真自然人声 | 极致自然语调 |

**实用特性**
- **Test Voice 连通性测试**：填完 Key/Endpoint 点击即可实测延迟并试听语音。
- **缓存与预合成**：合成后的音频按 `SHA-256(引擎+音色+文本)` 自动存入本地 IndexedDB，同句复练零延迟、不重复扣费，并在播当前句时静默预合成下一句（Lookahead = 1）；超出上限（默认 100 MB）自动 LRU 淘汰，也可随时一键清空。
- **中 / 英 / 中英三种界面模式**：可在 Side Panel 顶栏一键循环切换（`中` / `EN` / `中英`），或在 **Settings** 与内置文档页中切换，所有界面即时联动并持久化。
- **内置离线图文文档**：插件自带离线 `guide.html` 使用指南（含全套截图与快捷键表），点击 Side Panel 顶栏书本图标、空状态「图文使用指南」或设置页入口即可跳转学习，首次安装也会自动打开。
- **双主题切换**：提供 **Warm Studio Paper（浅色）** 与 **Carbon Studio（深色）**，默认跟随系统。

</td>
<td width="44%" align="center">
<img src="docs/images/04-settings-tts.png" alt="Settings and TTS Configuration View" width="320" />
<br /><sub>Settings：BYOK 语音合成配置、Test Voice 延迟检测、设备端 ASR 与缓存管理</sub>
</td>
</tr>
</table>

---

## 全键盘快捷键流

在 Side Panel 练习页中，高频操作均为 **0ms 零动画延迟响应**，全程几乎不需要碰鼠标：

| 快捷键 | 功能说明 |
| --- | --- |
| `Space` | 开始录音 / 结束录音 / 对比态重录（Retry） |
| `Shift + Space`（按住） | **Push-to-Talk 极速跟读**：在网页或面板任意位置按住即暂停并录音，松手即定稿并自动 A→B 对比 |
| `R` | 重播当前原声 / TTS |
| `A` | 播放 **原声 → 你的录音** 连续 AB 对比 |
| `B` | 开关 **Blind Listen** 盲听文字遮罩 |
| `N` / `P` | 下一句 / 上一句 |
| `Alt + Shift + S` | 全局唤起 Shadolo Side Panel |

---

## 多语言与评分机制

Shadolo 的评分与断句引擎针对多语种做了完整重构：
- **Unicode + `Intl.Segmenter` 分词**：完整保留拉丁重音字母（`é, ñ, ü`），并原生支持中文、日文、韩文等无空格语系分词，不再出现非英文文本归零的问题。
- **英语口语缩略词迭代展开**：自动等价对齐 `gonna` / `wanna` / `it's` / `can't` / `dunno`（二次展开为 `do not know`）等常见口语形式。
- **严格短词与精确配对**：长度 `<= 3` 的短词要求精确匹配（避免 `in/on`、`is/it` 误判为正确），带权 LCS 保留一一映射关系，并对大量无关多读词施加精度衰减。

---

## 隐私与架构设计

- **零自有后端**：Shadolo 不包含任何开发者服务器、账号体系或埋点遥测。
- **设备端语音识别优先**：开启 `Prefer On-Device Recognition` 后，优先调用 Chrome 本地设备端 Web Speech 语言包（音频不离开电脑）；若当前语种暂不支持设备端识别，会降级到 Chrome 云端识别，并在界面明确显示 `On-device ASR` 或 `Chrome Cloud ASR`。
- **数据全部留在本机**：TTS 音频缓存、自录音频、断点进度与难句本全部存储在浏览器本地 `IndexedDB` 与 `chrome.storage.local`；配置 BYOK API Key 后，请求仅直接发往你本人填写的 TTS 服务商地址。

---

## 本地开发与测试

```bash
# 安装依赖
pnpm install

# 启动 WXT 开发热重载模式
pnpm dev

# TypeScript 严格类型检查
pnpm typecheck

# 运行 Vitest 单元测试（评分、断句、状态机、TTS IndexedDB 缓存）
pnpm test

# 构建生产版 Chrome MV3 扩展 (.output/chrome-mv3)
pnpm build

# 打包发布用 zip
pnpm zip
```

### 目录结构

```text
Shadolo/
├── DESIGN.md                         # Acoustic Studio 视觉与 Emil 动效交互契约
├── docs/images/                      # README 图文展示素材
├── public/icon/                      # 扩展图标 (16 / 48 / 128)
├── src/
│   ├── core/                         # 纯逻辑层：类型、多语言断句、评分、统一状态机
│   ├── storage/                      # Dexie IndexedDB（缓存/进度/难句/录音）与设置存储
│   ├── tts/                          # 分层 TTS 引擎（Web Speech / OpenAI 兼容 / Azure / ElevenLabs）
│   ├── audio/                        # 波形提取、AB 播放器、MediaRecorder、设备端优先 ASR
│   └── entrypoints/
│       ├── background.ts             # Side Panel 唤起、右键菜单与消息路由
│       ├── youtube-bridge.content.ts # MAIN world 毫秒级 json3 字幕提取与多语言 DOM 兜底
│       ├── content.ts                # Shadow DOM 划词气泡、Readability 正文提取、rVFC 控停
│       └── sidepanel/                # React 19 + Tailwind v4 + Radix UI + Sonner 工作台
└── tests/                            # Vitest 自动化回归测试套件
```

---

## 常见问题（FAQ）

<details>
<summary><strong>1. YouTube 页面点 Load 提示无法连接或没抓到字幕？</strong></summary>

- 刚加载扩展后，请先**刷新一次**已经打开的 YouTube 页面，让内容脚本重新挂载。
- 请确认该视频本身具备字幕（CC 图标可用）。Shadolo 会优先抓取毫秒级 `json3` 多轨字幕，若遇特殊视频则自动回退到多语言 DOM 字幕面板读取。
</details>

<details>
<summary><strong>2. 如何接入本机部署的免费高质量 TTS（如 Kokoro / Qwen-TTS / MiMo 代理）？</strong></summary>

1. 打开 Side Panel 右上角 **Settings** → 选择 **OpenAI / Compatible**。
2. **Base URL** 填入你的本地兼容接口地址（例如 `http://127.0.0.1:8880/v1`），**API Key** 填入对应密钥（无鉴权本地服务填任意占位符即可），并填好 `Model` 与 `Voice`。
3. 点击 **Test Voice** 试听通过后，网页文章即可享受与视频一致的真实波形、倍速与本地缓存！
</details>

<details>
<summary><strong>3. 不想让语音识别打分，只想纯听原声 + 录自己声音做 AB 对比可以吗？</strong></summary>

可以。即使浏览器不支持 Web Speech 或识别为空，Shadolo 依然会完整保存你的本地麦克风录音并生成双轨波形，随时按 `A` 进行原声与自录交错对比。
</details>
