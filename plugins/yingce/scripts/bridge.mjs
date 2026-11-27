import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

export async function endpoint(explicit) {
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
  const candidates = [explicit, process.env.YINGCE_AUTOMATION_FILE,
    join(appData, 'ai-video', 'automation.json'),
    join(appData, '映册 AI 创作工作台', 'automation.json')].filter(Boolean);
  for (const file of candidates) {
    try {
      const value = JSON.parse(await readFile(file, 'utf8'));
      if (value.app !== 'com.yingce.studio' || value.protocol !== 1 ||
          !Number.isInteger(value.port) || value.port < 1 || value.port > 65535 ||
          typeof value.token !== 'string' || !/^[a-f0-9]{64}$/.test(value.token)) {
        throw new Error('映册通信文件格式不正确');
      }
      return value;
    } catch (error) {
      if (file === explicit || file === process.env.YINGCE_AUTOMATION_FILE) {
        throw new Error(`无法读取映册通信文件：${error.message}`);
      }
    }
  }
  throw new Error('未发现正在运行的映册。请先启动映册桌面应用。');
}

export async function call(method, args = [], file) {
  if (!(method === 'system.status' || method === 'system.methods' || method === 'system.events' || method.startsWith('studio.')) ||
      !Array.isArray(args)) throw new Error('不支持的映册方法或参数');
  const { port, token } = await endpoint(file);
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${port}/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: 'yingce', method, args }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    throw new Error(`无法连接映册，请确认应用仍在运行：${error.message}`);
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `映册请求失败 (${response.status})`);
  return data.result;
}
