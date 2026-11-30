import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

export function botReply(message, siteUrl) {
  if (message?.chat?.type !== 'private') return null;
  const text = message.text || '';
  if (text.startsWith('/template')) return 'Пример для импорта на сайте:\nОльга Иванова | 1941 | Томск\nИван Иванов | 1964 | Новосибирск\nОльга Иванова -> Иван Иванов\n\nОткройте древо и нажмите «Добавить из текста».';
  if (text.startsWith('/questions')) return 'Расспросите родных:\n1. Полные имена и годы рождения родителей.\n2. Где семья жила и когда переезжала?\n3. Какие истории и фотографии важно сохранить?\nЗапишите ответы и добавьте их в профиль на сайте.';
  return 'Древо — семейный архив.\nОткрыть сайт: ' + siteUrl + '\n/template — пример текстового импорта\n/questions — вопросы для семейного интервью\nБот помогает начать сбор истории. Файлы и рассказы добавляйте на сайте после входа.';
}

export async function runBot(config = process.env, fetcher = fetch, signal) {
  if (!config.TELEGRAM_BOT_TOKEN || !config.PUBLIC_URL) throw new Error('Задайте TELEGRAM_BOT_TOKEN и PUBLIC_URL в окружении');
  const siteUrl = new URL(config.PUBLIC_URL);
  if (siteUrl.protocol !== 'https:') throw new Error('PUBLIC_URL должен начинаться с https://');
  const base = 'https://api.telegram.org/bot' + config.TELEGRAM_BOT_TOKEN + '/';
  const call = async (method, body) => {
    const response = await fetcher(base + method, { method: 'POST', headers: { 'content-type':'application/json' }, body: JSON.stringify(body), signal: signal || AbortSignal.timeout(40000) });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error('Telegram API недоступен');
    return result.result;
  };
  let offset = 0;
  while (!signal?.aborted) {
    try {
      const updates = await call('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
      for (const update of updates) {
        const reply = botReply(update.message, siteUrl.href);
        if (reply) await call('sendMessage', { chat_id: update.message.chat.id, text: reply });
        offset = update.update_id + 1;
      }
    } catch {
      if (signal?.aborted) break;
      console.error('Telegram временно недоступен. Повтор через 5 секунд.');
      await wait(5000, undefined, { signal }).catch(() => {});
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController();
  process.on('SIGINT', () => controller.abort());
  process.on('SIGTERM', () => controller.abort());
  runBot(process.env, fetch, controller.signal).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
