/**
 * 数据存储模块 - 内存实现
 * 替代 better-sqlite3（避免原生编译依赖问题）
 * 使用内存 Map + 可选 JSON 文件持久化
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================
// 类型定义
// ============================================================

export interface DbSession {
  id: string;
  title: string;
  model: string;
  sdk_session_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  created_at: string;
  tool_calls: string | null;
}

// ============================================================
// 内存存储
// ============================================================

const sessions = new Map<string, DbSession>();
const messages = new Map<string, DbMessage[]>();
const dataDir = path.join(__dirname, '..', 'data');

// 确保数据目录存在
function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

// 持久化文件路径
function getDataFilePath(): string {
  ensureDataDir();
  return path.join(dataDir, 'chat-data.json');
}

/** 从文件加载（启动时调用） */
export function loadData(): void {
  try {
    const filePath = getDataFilePath();
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const data = JSON.parse(raw);
      if (data.sessions) {
        for (const [id, sess] of Object.entries(data.sessions) as [string, DbSession][]) {
          sessions.set(id, sess);
        }
      }
      if (data.messages) {
        for (const [sessionId, msgs] of Object.entries(data.messages) as [string, DbMessage[]][]) {
          messages.set(sessionId, msgs);
        }
      }
      console.log(`[DB] 已从文件加载 ${sessions.size} 个会话`);
    }
  } catch (e) {
    console.log('[DB] 无持久化数据或加载失败，使用空数据库');
    console.log(`[DB] 原因: ${(e as Error).message}`);
  }
}

/** 保存到文件 */
export function saveData(): void {
  try {
    const data: Record<string, unknown> = {};
    const sessionsObj: Record<string, DbSession> = {};
    sessions.forEach((v, k) => { sessionsObj[k] = v; });
    const messagesObj: Record<string, DbMessage[]> = {};
    messages.forEach((v, k) => { messagesObj[k] = v; });

    data.sessions = sessionsObj;
    data.messages = messagesObj;

    fs.writeFileSync(getDataFilePath(), JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.error('[DB] 持久化保存失败:', (e as Error).message);
  }
}

// ============================================================
// 会话操作
// ============================================================

export function getAllSessions(): DbSession[] {
  return Array.from(sessions.values()).sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

export function getSession(id: string): DbSession | undefined {
  return sessions.get(id);
}

export function createSession(session: DbSession): DbSession {
  sessions.set(session.id, session);
  messages.set(session.id, []);
  saveData();
  return session;
}

export function updateSession(
  id: string,
  updates: Partial<Pick<DbSession, 'title' | 'model' | 'sdk_session_id'>>
): boolean {
  const existing = sessions.get(id);
  if (!existing) return false;
  const updated = { ...existing, ...updates, updated_at: new Date().toISOString() };
  sessions.set(id, updated);
  saveData();
  return true;
}

export function deleteSession(id: string): boolean {
  const ok = sessions.delete(id);
  messages.delete(id);
  saveData();
  return ok;
}

// ============================================================
// 消息操作
// ============================================================

export function getMessagesBySession(sessionId: string): DbMessage[] {
  return messages.get(sessionId) || [];
}

export function createMessage(message: DbMessage): DbMessage {
  const msgs = messages.get(message.session_id);
  if (msgs) {
    msgs.push(message);
  } else {
    messages.set(message.session_id, [message]);
  }
  // 更新会话时间戳
  const session = sessions.get(message.session_id);
  if (session) {
    session.updated_at = message.created_at;
  }
  saveData();
  return message;
}

export function updateMessage(
  id: string,
  updates: Partial<Pick<DbMessage, 'content' | 'tool_calls'>>
): boolean {
  for (const [, msgs] of messages.entries()) {
    const msg = msgs.find(m => m.id === id);
    if (msg) {
      Object.assign(msg, updates);
      saveData();
      return true;
    }
  }
  return false;
}

export function deleteMessage(id: string): boolean {
  for (const [, msgs] of messages.entries()) {
    const idx = msgs.findIndex(m => m.id === id);
    if (idx >= 0) {
      msgs.splice(idx, 1);
      saveData();
      return true;
    }
  }
  return false;
}

export function createMessages(newMessages: DbMessage[]): void {
  for (const msg of newMessages) {
    createMessage(msg);
  }
}

export function clearAllData(): void {
  sessions.clear();
  messages.clear();
  saveData();
}
