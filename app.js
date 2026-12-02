const DEFAULT_DOMAIN = 'izhget';
const POSTS_COUNT = 5;
const API_VERSION = '5.199';

const dom = {
  groupTitle: document.getElementById('groupTitle'),
  groupSubtitle: document.getElementById('groupSubtitle'),
  domainInput: document.getElementById('domainInput'),
  tokenInput: document.getElementById('tokenInput'),
  tokenBox: document.getElementById('tokenBox'),
  toggleSettingsBtn: document.getElementById('toggleSettingsBtn'),
  saveTokenBtn: document.getElementById('saveTokenBtn'),
  loadBtn: document.getElementById('loadBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  openVkBtn: document.getElementById('openVkBtn'),
  errorBox: document.getElementById('errorBox'),
  statusText: document.getElementById('statusText'),
  lastUpdateText: document.getElementById('lastUpdateText'),
  feed: document.getElementById('feed'),
  lightbox: document.getElementById('lightbox'),
  lightboxImg: document.getElementById('lightboxImg')
};

// Извлечение короткого имени паблика из любой ссылки
function parseDomain(raw) {
  let clean = (raw || '').trim();
  if (!clean) return DEFAULT_DOMAIN;
  clean = clean.replace(/^https?:\/\/(m\.)?(vk\.com|vk\.ru)\//i, '');
  clean = clean.replace(/^@/, '');
  clean = clean.split(/[/?#]/)[0];
  return clean || DEFAULT_DOMAIN;
}

// Обновление ссылки для кнопки "Открыть в ВК"
function updateVkButton(domain) {
  const webUrl = `https://vk.ru/${domain}`;
  dom.openVkBtn.href = webUrl;
  dom.openVkBtn.onclick = (e) => {
    if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      e.preventDefault();
      window.location.href = `vk://vk.com/${domain}`;
      setTimeout(() => {
        window.open(webUrl, '_blank', 'noopener');
      }, 600);
    }
  };
}

// JSONP-вызов к VK API в обход CORS
function callVkApi(method, params) {
  return new Promise((resolve, reject) => {
    const callbackName = `vk_cb_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const script = document.createElement('script');
    const query = new URLSearchParams({
      ...params,
      v: API_VERSION,
      callback: callbackName
    });

    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('Таймаут ответа от VK API. Проверьте подключение или токен.'));
    }, 12000);

    function cleanup() {
      clearTimeout(timeout);
      delete window[callbackName];
      if (script.parentNode) script.parentNode.removeChild(script);
    }

    window[callbackName] = (data) => {
      cleanup();
      if (data.error) {
        reject(new Error(`Ошибка ВК (${data.error.error_code}): ${data.error.error_msg}`));
      } else {
        resolve(data.response);
      }
    };

    script.onerror = () => {
      cleanup();
      reject(new Error('Не удалось загрузить скрипт VK API (возможно, блокировщик рекламы блокирует api.vk.com).'));
    };

    script.src = `https://api.vk.com/method/${method}?${query.toString()}`;
    document.body.appendChild(script);
  });
}

// Форматирование текста поста (ссылки и ВК-упоминания)
function formatPostText(text) {
  if (!text) return '';
  let escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  escaped = escaped.replace(/\[(club|public|event|id)(\d+)\|([^\]]+)\]/g, (_, type, id, label) => {
    const prefix = type === 'id' ? 'id' : 'club';
    return `<a href="https://vk.ru/${prefix}${id}" target="_blank" rel="noopener">${label}</a>`;
  });

  escaped = escaped.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    return `<a href="${url}" target="_blank" rel="noopener">${url}</a>`;
  });

  return escaped;
}

// Выбор лучшего размера фото из массива sizes
function getBestPhotoUrl(photo) {
  if (!photo || !photo.sizes) return null;
  const priority = ['w', 'z', 'y', 'x', 'r', 'q', 'p', 'm', 's'];
  for (const type of priority) {
    const found = photo.sizes.find((s) => s.type === type);
    if (found) return found.url;
  }
  return photo.sizes[photo.sizes.length - 1]?.url || null;
}

// Форматирование точной даты
function formatDate(unixTime) {
  const date = new Date(unixTime * 1000);
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit'
  });
}

// Счётчик времени назад от текущего момента
function formatTimeAgo(unixTime) {
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixTime);
  const totalMinutes = Math.floor(diffSec / 60);
  const totalHours = Math.floor(totalMinutes / 60);

  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    return `${days} дн. назад`;
  }

  if (totalHours >= 1) {
    const minutes = totalMinutes % 60;
    return minutes > 0
      ? `${totalHours} ч. ${minutes} мин. назад`
      : `${totalHours} ч. назад`;
  }

  if (totalMinutes >= 1) {
    return `${totalMinutes} мин. назад`;
  }

  return 'только что';
}

// Отрисовка вложений (фото и ссылки)
function renderAttachments(attachments) {
  if (!attachments || !attachments.length) return '';

  const photos = attachments
    .filter((a) => a.type === 'photo')
    .map((a) => getBestPhotoUrl(a.photo))
    .filter(Boolean);

  const links = attachments
    .filter((a) => a.type === 'link')
    .map((a) => a.link);

  let html = '';

  if (photos.length) {
    const singleClass = photos.length === 1 ? 'single' : '';
    html += `<div class="attachments ${singleClass}">`;
    photos.forEach((url) => {
      html += `<img class="att-photo" src="${url}" data-full-src="${url}" loading="lazy" alt="Вложение" />`;
    });
    html += '</div>';
  }

  links.forEach((link) => {
    html += `
      <div class="attachments single">
        <a class="att-link" href="${link.url}" target="_blank" rel="noopener">
          ${link.title || link.url}
          <span>${link.caption || 'Внешняя ссылка'}</span>
        </a>
      </div>
    `;
  });

  return html;
}

// Отрисовка всей ленты
function renderFeed(response, domain) {
  const items = response.items || [];
  const groups = response.groups || [];
  const groupInfo = groups[0];

  if (groupInfo) {
    dom.groupTitle.textContent = groupInfo.name;
    dom.groupSubtitle.textContent = `vk.ru/${groupInfo.screen_name} • последние ${items.length} записей`;
  } else {
    dom.groupTitle.textContent = domain;
    dom.groupSubtitle.textContent = `vk.ru/${domain}`;
  }

  const lastSeenKey = `vk_last_seen_${domain}`;
  const lastSeenId = Number(localStorage.getItem(lastSeenKey) || 0);

  const maxPostId = items.reduce((max, p) => Math.max(max, p.id), 0);
  if (maxPostId > lastSeenId) {
    localStorage.setItem(lastSeenKey, String(maxPostId));
  }

  if (!items.length) {
    dom.feed.innerHTML = '<div class="post">В этом сообществе пока нет открытых записей.</div>';
    return;
  }

  const newestTimestamp = Math.max(...items.map((p) => p.date));

  dom.feed.innerHTML = items.map((post) => {
    const isPinned = Boolean(post.is_pinned);
    const isNewest = post.date === newestTimestamp;
    const isNewSinceLastVisit = lastSeenId > 0 && post.id > lastSeenId;

    let badges = '';
    if (isPinned) badges += '<span class="badge badge-pinned">Закреп</span>';
    if (isNewest) badges += '<span class="badge badge-latest">Последний</span>';
    if (isNewSinceLastVisit) badges += '<span class="badge badge-new">Новый</span>';

    let repostHtml = '';
    if (post.copy_history && post.copy_history.length) {
      const orig = post.copy_history[0];
      repostHtml = `
        <div class="repost">
          <div class="repost-header">↳ Репост от ${formatDate(orig.date)} (${formatTimeAgo(orig.date)})</div>
          <div class="post-text">${formatPostText(orig.text)}</div>
          ${renderAttachments(orig.attachments)}
        </div>
      `;
    }

    const postUrl = `https://vk.ru/wall${post.owner_id}_${post.id}`;
    const views = post.views ? `👁 ${post.views.count}` : '';

    return `
      <article class="post ${isNewest ? 'latest' : ''}">
        <div class="post-meta">
          <div class="post-time">
            <span>${formatDate(post.date)}</span>
            <span>•</span>
            <span class="time-ago">${formatTimeAgo(post.date)}</span>
          </div>
          <div class="badges">${badges}</div>
        </div>
        ${post.text ? `<div class="post-text">${formatPostText(post.text)}</div>` : ''}
        ${renderAttachments(post.attachments)}
        ${repostHtml}
        <div class="post-footer">
          <span>${views}</span>
          <a class="post-link" href="${postUrl}" target="_blank" rel="noopener">Открыть пост в ВК ↗</a>
        </div>
      </article>
    `;
  }).join('');
}

// Основная функция загрузки
async function loadFeed() {
  dom.errorBox.hidden = true;
  dom.errorBox.textContent = '';

  const domain = parseDomain(dom.domainInput.value);
  dom.domainInput.value = `https://vk.ru/${domain}`;
  localStorage.setItem('vk_saved_domain', domain);
  updateVkButton(domain);

  const token = localStorage.getItem('vk_service_token') || dom.tokenInput.value.trim();
  if (!token) {
    dom.tokenBox.classList.add('open');
    dom.statusText.textContent = 'Требуется сервисный ключ ВК';
    showError('Укажите сервисный ключ доступа ВК в настройках выше и нажмите «Сохранить ключ».');
    return;
  }

  dom.loadBtn.disabled = true;
  dom.refreshBtn.disabled = true;
  dom.statusText.textContent = `Загрузка постов из ${domain}...`;

  try {
    const response = await callVkApi('wall.get', {
      domain,
      count: POSTS_COUNT,
      extended: 1,
      access_token: token
    });

    renderFeed(response, domain);
    dom.statusText.textContent = `Загружено постов: ${response.items.length}`;
    dom.lastUpdateText.textContent = 'Обновлено в ' + new Date().toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch (err) {
    showError(err.message);
    dom.statusText.textContent = 'Ошибка загрузки';
  } finally {
    dom.loadBtn.disabled = false;
    dom.refreshBtn.disabled = false;
  }
}

function showError(msg) {
  dom.errorBox.textContent = msg;
  dom.errorBox.hidden = false;
}

// Лайтбокс по клику на фото внутри ленты
dom.feed.addEventListener('click', (e) => {
  const img = e.target.closest('.att-photo');
  if (!img) return;
  const fullSrc = img.dataset.fullSrc || img.src;
  dom.lightboxImg.src = fullSrc;
  dom.lightbox.classList.add('active');
  dom.lightbox.setAttribute('aria-hidden', 'false');
});

function closeLightbox() {
  dom.lightbox.classList.remove('active');
  dom.lightbox.setAttribute('aria-hidden', 'true');
  dom.lightboxImg.src = '';
}

dom.lightbox.addEventListener('click', closeLightbox);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && dom.lightbox.classList.contains('active')) {
    closeLightbox();
  }
});

// События кнопок
dom.toggleSettingsBtn.addEventListener('click', () => {
  dom.tokenBox.classList.toggle('open');
});

dom.saveTokenBtn.addEventListener('click', () => {
  const val = dom.tokenInput.value.trim();
  if (val) {
    localStorage.setItem('vk_service_token', val);
    dom.tokenBox.classList.remove('open');
    loadFeed();
  }
});

dom.loadBtn.addEventListener('click', loadFeed);
dom.refreshBtn.addEventListener('click', loadFeed);

dom.domainInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loadFeed();
});

// Инициализация при открытии страницы
(function init() {
  const savedDomain = localStorage.getItem('vk_saved_domain') || DEFAULT_DOMAIN;
  const savedToken = localStorage.getItem('vk_service_token') || '';

  dom.domainInput.value = `https://vk.ru/${savedDomain}`;
  dom.tokenInput.value = savedToken;
  updateVkButton(savedDomain);

  if (!savedToken) {
    dom.tokenBox.classList.add('open');
  } else {
    loadFeed();
  }
})();
