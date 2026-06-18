# ⚡ Circuit AI Studio

基于 CodeBuddy Agent SDK 构建的智能电路设计工作台，集成**拖拽画图 + 电路仿真 + AI 辅助**三大核心模块。

## 🚀 功能特性

### 🖱️ 拖拽画图模块
- 丰富的电子元器件库（电阻、电容、电感、电源、半导体等 14 类）
- 拖拽放置 + 端口连线操作
- 画布缩放（滚轮）和平移（Alt + 拖拽）
- 元件属性编辑面板（阻值/容值/电压等）
- 导入/导出 JSON 格式电路图
- 撤销/重做支持（Ctrl+Z / Ctrl+Y）

### ⚡ 电路仿真模块
- 基于节点分析法的 DC 工作点仿真
- 节点电压表 + 支路电流/功率表
- 实时波形图（电压/电流随时间变化）
- 导出仿真结果 CSV 文件
- 电路错误检查与警告

### 🤖 AI 辅助模块（CodeBuddy SDK）
- 自然语言描述自动生成电路图
- 智能识别电路错误并给出修复建议
- AI 一键优化电路设计方案
- 快捷提示词（分压器、LED限流、RC滤波器等）
- 流式 AI 响应，应用操作按钮

## 📦 安装与运行

### 环境要求
- Node.js 18+
- CodeBuddy API Key（从 https://www.codebuddy.cn 获取）

### 浏览器开发模式

```bash
# 克隆项目
cd circuit-ai-studio

# 安装依赖
npm install

# 配置 API Key
cp .env.example .env
# 编辑 .env 填入你的 CODEBUDDY_API_KEY

# 启动开发服务器（同时启动 Express 后端 + Vite 前端）
npm run dev
```

访问 http://localhost:5173 查看应用。

### Electron 桌面模式

```bash
# 开发模式（启动所有服务 + Electron 窗口）
npm run electron:dev

# 生产打包
npm run electron:build
```

## 🏗️ 项目结构

```
circuit-ai-studio/
├── electron/              # Electron 主进程
│   ├── main.cjs          # 主进程入口（与 Web 层解耦）
│   └── preload.cjs       # 预加载脚本
├── server/                # Express 后端
│   ├── index.ts          # API 服务器（含 AI 电路接口）
│   └── db.ts             # SQLite 数据库
├── src/
│   ├── circuit/           # 电路核心逻辑
│   │   ├── componentDefs.ts  # 元器件定义库
│   │   └── simulator.ts      # 电路仿真引擎
│   ├── components/
│   │   └── canvas/        # 画布相关组件
│   │       ├── CircuitCanvas.tsx    # 主画布（拖拽/连线/缩放）
│   │       ├── CircuitSymbol.tsx    # SVG 元件符号渲染
│   │       ├── ComponentPalette.tsx # 左侧元件库面板
│   │       ├── PropertyPanel.tsx    # 右侧属性编辑面板
│   │       ├── SimulationPanel.tsx  # 底部仿真控制台
│   │       └── AIAssistant.tsx      # 右侧 AI 助手面板
│   ├── hooks/
│   │   └── useCircuit.ts  # 电路状态管理 Hook
│   ├── pages/
│   │   └── CircuitStudio.tsx  # 电路工作台主页面
│   └── types.ts           # 完整类型定义
├── package.json
└── .env.example
```

## 🔧 技术栈

| 层级 | 技术 |
|------|------|
| 前端框架 | React 18 + TypeScript + Vite |
| UI 组件 | TDesign React + Tailwind CSS |
| AI 能力 | CodeBuddy Agent SDK (`@tencent-ai/agent-sdk`) |
| 后端 | Express 4 + SSE 流式传输 |
| 数据库 | SQLite (better-sqlite3) |
| 桌面端 | Electron 32 |
| 电路仿真 | 自研节点分析引擎 |

## ⌨️ 快捷键

| 操作 | 快捷键 |
|------|--------|
| 撤销 | Ctrl+Z |
| 重做 | Ctrl+Y |
| 删除选中 | Delete / Backspace |
| 取消连线 | Escape |
| 画布平移 | Alt + 拖拽 |
| 画布缩放 | 滚轮 |

## 📡 API 说明

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/ai/chat` | POST | AI 电路辅助（SSE 流式） |
| `/api/chat` | POST | 普通 AI 对话（SSE 流式） |
| `/api/sessions` | GET/POST | 会话管理 |
| `/api/models` | GET | 获取可用模型列表 |
| `/api/health` | GET | 健康检查 |
