import fs from 'node:fs/promises';
import path from 'node:path';

const DOMAIN = process.env.VK_DOMAIN || 'izhget';
const TAG = (process.env.VK_TAG || '#срочно').trim().toLowerCase();
const VK_TOKEN = process.env.VK_SERVICE_TOKEN;
const TG_TOKEN = process.env.TG_BOT_TOKEN;
const TG_CHAT_ID = process.env.TG_CHAT_ID;
const STATE_FILE = process.env.STATE_FILE || path.resolve('bot/.state.json');

if (!VK_TOKEN || !TG_TOKEN || !TG_CHAT_ID) {
  console.error('Missing required env vars: VK_SERVICE_TOKEN, TG_BOT_TOKEN, TG_CHAT_ID');
  process.exit(1);
}

async function readState() {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      lastNotifiedId: Number(parsed.lastNotifiedId) || 0
    };
  } catch {
    return { lastNotifiedId: 0 };
  }
}

async function writeState(state) {
  await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });
  await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

function hasTag(post, tag) {
  if (!tag) return true;
  const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
  const mainText = (post.text || '').toLowerCase();
  const repostText =
    post.copy_history && post.copy_history[0] && post.copy_history[0].text
      ? post.copy_history[0].text.toLowerCase()
      : '';
  return mainText.includes(cleanTag) || repostText.includes(cleanTag);
}

function cleanVkMarkup(text) {
  return (text || '')
    .replace(/\[(club|public|event|id)\d+\|([^\]]+)\]/g, '$2')
    .trim();
}

async function fetchWallPosts() {
  const url = new URL('https://api.vk.com/method/wall.get');
  url.searchParams.set('domain', DOMAIN);
  url.searchParams.set('count', '5');
  url.searchParams.set('v', '5.199');
  url.searchParams.set('access_token', VK_TOKEN);

  const res = await fetch(url);
  const data = await res.json();

  if (data.error) {
    throw new Error(`VK API error (${data.error.error_code}): ${data.error.error_msg}`);
  }

  return data.response?.items || [];
}

async function sendTelegramMessage(text) {
  const res = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: TG_CHAT_ID,
      text,
      disable_web_page_preview: true
    })
  });

  const data = await res.json();
  if (!data.ok) {
    throw new Error(`Telegram API error: ${data.description || 'unknown error'}`);
  }
}

async function run() {
  const state = await readState();
  const posts = await fetchWallPosts();

  const matching = posts
    .filter((p) => !p.is_pinned && hasTag(p, TAG))
    .sort((a, b) => a.id - b.id);

  const newPosts = matching.filter((p) => p.id > state.lastNotifiedId);

  if (!newPosts.length) {
    console.log('No new matching posts.');
    return;
  }

  for (const post of newPosts) {
    const body = cleanVkMarkup(post.text);
    const link = `https://vk.ru/wall${post.owner_id}_${post.id}`;
    const message = [body, link].filter(Boolean).join('\n\n');

    await sendTelegramMessage(message);
    state.lastNotifiedId = Math.max(state.lastNotifiedId, post.id);
    await writeState(state);
    console.log(`Sent post ${post.id} to Telegram.`);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
