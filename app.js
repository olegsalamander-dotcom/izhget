const DEFAULT_DOMAIN = 'izhget';
const POSTS_COUNT = 5;
const API_VERSION = '5.199';

const state = {
  domain: DEFAULT_DOMAIN,
  tagFilter: '',
  textOnly: false,
  rawPosts: [],
  visiblePosts: [],
  offset: 0,
  totalCount: null,
  newestTimestamp: 0,
  lastSeenId: 0,
  groupName: '',
  screenName: ''
};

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

// Спойлер со всеми настройками (включая поле ссылки на паблик)
const controlsSpoiler = document.querySelector('.controls');
controlsSpoiler.setAttribute('aria-hidden', 'true');

// Кнопка переключения режима "Только текст" в шапке
const textOnlyBtn = document.createElement('button');
textOnlyBtn.id = 'textOnlyBtn';
textOnlyBtn.type = 'button';
textOnlyBtn.textContent = 'Только текст';
textOnlyBtn.title = 'Скрыть изображения и показывать только текст постов';
dom.refreshBtn.insertAdjacentElement('afterend', textOnlyBtn);

// Добавляем поле фильтра по тегу в блок настроек
const tagRow = document.createElement('div');
tagRow.className = 'settings-row';
tagRow.innerHTML = `
  <div class="input-group">
    <label for="tagInput">Фильтр по тегу (например: #срочно@izhget или срочно)</label>
    <input id="tagInput" type="text" placeholder="#срочно@izhget" />
  </div>
  <div class="settings-buttons">
    <button id="applyTagBtn" type="button">Применить</button>
    <button id="clearTagBtn" type="button">Сбросить</button>
  </div>
`;
dom.tokenBox.insertBefore(tagRow, dom.tokenBox.firstElementChild);

const tagInput = document.getElementById('tagInput');
const applyTagBtn = document.getElementById('applyTagBtn');
const clearTagBtn = document.getElementById('clearTagBtn');

// Индикатор активного фильтра в строке статуса
const activeFilterBadge = document.createElement('span');
activeFilterBadge.className = 'filter-pill';
activeFilterBadge.hidden = true;
dom.statusText.insertAdjacentElement('afterend', activeFilterBadge);

// Блок с кнопкой "Загрузить ещё" после ленты
const loadMoreWrap = document.createElement('div');
loadMoreWrap.className = 'load-more-wrap';
loadMoreWrap.hidden = true;

const loadMoreBtn = document.createElement('button');
loadMoreBtn.id = 'loadMoreBtn';
loadMoreBtn.type = 'button';
loadMoreBtn.textContent = `↓ Загрузить ещё ${POSTS_COUNT} постов`;
loadMoreWrap.appendChild(loadMoreBtn);
dom.feed.insertAdjacentElement('afterend', loadMoreWrap);

// Управление спойлером настроек
function setSettingsOpen(open) {
  controlsSpoiler.classList.toggle('open', open);
  controlsSpoiler.setAttribute('aria-hidden', String(!open));
  dom.toggleSettingsBtn.classList.toggle('active-toggle', open);
}

// Обновление состояния кнопки "Только текст"
function syncTextOnlyButton() {
  textOnlyBtn.classList.toggle('active-toggle', state.textOnly);
  textOnlyBtn.setAttribute('aria-pressed', String(state.textOnly));
  textOnlyBtn.textContent = state.textOnly ? 'Только текст: ВКЛ' : 'Только текст';
}

// Нормализация тега для поиска
function normalizeTag(raw) {
  let clean = (raw || '').trim().toLowerCase();
  if (!clean) return '';
  if (!clean.startsWith('#')) clean = `#${clean}`;
  return clean;
}

// Проверка поста по активному тегу
function matchesTagFilter(post, tag) {
  if (!tag) return true;
  const mainText = (post.text || '').toLowerCase();
  const repostText = (post.copy_history && post.copy_history[0] && post.copy_history[0].text)
    ? post.copy_history[0].text.toLowerCase()
    : '';
  return mainText.includes(tag) || repostText.includes(tag);
}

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

// Класс раскладки плитки в зависимости от числа фото
function getPhotoGridClass(count) {
  if (count <= 1) return 'count-1';
  if (count === 2) return 'count-2';
  if (count === 3) return 'count-3';
  if (count === 4) return 'count-4';
  return 'count-5plus';
}

// Отрисовка вложений (в режиме "только текст" картинки скрываются)
function renderAttachments(attachments) {
  if (!attachments || !attachments.length) return '';

  const photos = state.textOnly
    ? []
    : attachments
        .filter((a) => a.type === 'photo')
        .map((a) => getBestPhotoUrl(a.photo))
        .filter(Boolean);

  const links = attachments
    .filter((a) => a.type === 'link')
    .map((a) => a.link);

  let html = '';

  if (photos.length) {
    const gridClass = getPhotoGridClass(photos.length);
    html += `<div class="photo-grid ${gridClass}">`;
    photos.forEach((url) => {
      html += `
        <div class="photo-tile" data-full-src="${url}">
          <img class="att-photo" src="${url}" loading="lazy" alt="Вложение" />
        </div>
      `;
    });
    html += '</div>';
  }

  if (links.length) {
    html += '<div class="link-attachments">';
    links.forEach((link) => {
      html += `
        <a class="att-link" href="${link.url}" target="_blank" rel="noopener">
          ${link.title || link.url}
          <span>${link.caption || 'Внешняя ссылка'}</span>
        </a>
      `;
    });
    html += '</div>';
  }

  return html;
}

// Отрисовка одной карточки поста
function renderPostCard(post) {
  const isPinned = Boolean(post.is_pinned);
  const isNewest = post.date === state.newestTimestamp;
  const isNewSinceLastVisit = state.lastSeenId > 0 && post.id > state.lastSeenId;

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
        ${orig.text ? `<div class="post-text">${formatPostText(orig.text)}</div>` : ''}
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
}

// Обновление бейджа фильтра
function updateFilterBadge() {
  if (state.tagFilter) {
    activeFilterBadge.textContent = `тег: ${state.tagFilter}`;
    activeFilterBadge.hidden = false;
  } else {
    activeFilterBadge.textContent = '';
    activeFilterBadge.hidden = true;
  }
}

// Обновление шапки и кнопки "Загрузить ещё"
function updateHeaderAndLoadMore() {
  updateFilterBadge();

  const label = state.groupName || state.domain;
  const shownCount = state.visiblePosts.length;
  const suffix = state.tagFilter
    ? `совпадений: ${shownCount} из ${state.rawPosts.length} проверенных`
    : `показано ${shownCount} записей`;

  dom.groupTitle.textContent = label;
  dom.groupSubtitle.textContent = `vk.ru/${state.screenName || state.domain} • ${suffix}`;

  const hasMoreOnWall = state.totalCount === null
    ? state.rawPosts.length > 0
    : state.offset < state.totalCount;

  loadMoreWrap.hidden = !hasMoreOnWall;
  loadMoreBtn.textContent = state.tagFilter
    ? `↓ Загрузить ещё ${POSTS_COUNT} постов для поиска ${state.tagFilter}`
    : `↓ Загрузить ещё ${POSTS_COUNT} постов`;
}

// Пересчёт видимых постов по текущему фильтру и режиму "только текст"
function applyFilterAndRender() {
  state.visiblePosts = state.rawPosts.filter((p) => matchesTagFilter(p, state.tagFilter));

  if (!state.visiblePosts.length) {
    const emptyText = state.tagFilter
      ? `Среди загруженных записей (${state.rawPosts.length}) нет постов с тегом <b>${state.tagFilter}</b>. Нажмите «Загрузить ещё», чтобы поискать глубже.`
      : 'В этом сообществе пока нет открытых записей.';
    dom.feed.innerHTML = `<div class="post">${emptyText}</div>`;
  } else {
    dom.feed.innerHTML = state.visiblePosts.map(renderPostCard).join('');
  }

  updateHeaderAndLoadMore();
  dom.statusText.textContent = state.tagFilter
    ? `Найдено постов: ${state.visiblePosts.length}`
    : `Показано постов: ${state.visiblePosts.length}`;
}

function setLoadingState(loading) {
  dom.loadBtn.disabled = loading;
  dom.refreshBtn.disabled = loading;
  loadMoreBtn.disabled = loading;
  applyTagBtn.disabled = loading;
  clearTagBtn.disabled = loading;
  if (loading) {
    loadMoreBtn.textContent = 'Загрузка...';
  }
}

// Основная функция загрузки
async function loadFeed({ append = false } = {}) {
  dom.errorBox.hidden = true;
  dom.errorBox.textContent = '';

  const domain = parseDomain(dom.domainInput.value);
  dom.domainInput.value = `https://vk.ru/${domain}`;
  localStorage.setItem('vk_saved_domain', domain);
  updateVkButton(domain);

  const token = localStorage.getItem('vk_service_token') || dom.tokenInput.value.trim();
  if (!token) {
    setSettingsOpen(true);
    dom.statusText.textContent = 'Требуется сервисный ключ ВК';
    showError('Укажите сервисный ключ доступа ВК в настройках выше и нажмите «Сохранить ключ».');
    return;
  }

  if (!append || state.domain !== domain) {
    state.domain = domain;
    state.rawPosts = [];
    state.visiblePosts = [];
    state.offset = 0;
    state.totalCount = null;
    state.newestTimestamp = 0;
    state.lastSeenId = Number(localStorage.getItem(`vk_last_seen_${domain}`) || 0);
    append = false;
  }

  setLoadingState(true);
  dom.statusText.textContent = append
    ? `Догрузка постов из ${domain}...`
    : `Загрузка постов из ${domain}...`;

  try {
    const response = await callVkApi('wall.get', {
      domain,
      count: POSTS_COUNT,
      offset: state.offset,
      extended: 1,
      access_token: token
    });

    const items = response.items || [];
    const groupInfo = (response.groups || [])[0];
    if (groupInfo) {
      state.groupName = groupInfo.name;
      state.screenName = groupInfo.screen_name;
    }
    if (typeof response.count === 'number') {
      state.totalCount = response.count;
    }

    const existingIds = new Set(state.rawPosts.map((p) => p.id));
    const uniqueNewItems = items.filter((p) => !existingIds.has(p.id));

    state.offset += items.length;
    state.rawPosts = append ? [...state.rawPosts, ...uniqueNewItems] : items;

    if (state.rawPosts.length) {
      state.newestTimestamp = Math.max(...state.rawPosts.map((p) => p.date));
      const maxPostId = state.rawPosts.reduce((max, p) => Math.max(max, p.id), 0);
      if (maxPostId > state.lastSeenId) {
        localStorage.setItem(`vk_last_seen_${domain}`, String(maxPostId));
        state.lastSeenId = maxPostId;
      }
    }

    applyFilterAndRender();

    if (append && !uniqueNewItems.length) {
      loadMoreWrap.hidden = true;
    }

    dom.lastUpdateText.textContent = 'Обновлено в ' + new Date().toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch (err) {
    showError(err.message);
    dom.statusText.textContent = 'Ошибка загрузки';
    updateHeaderAndLoadMore();
  } finally {
    setLoadingState(false);
  }
}

function showError(msg) {
  dom.errorBox.textContent = msg;
  dom.errorBox.hidden = false;
}

// Лайтбокс по клику на плитку фото
dom.feed.addEventListener('click', (e) => {
  const tile = e.target.closest('.photo-tile');
  if (!tile) return;
  const fullSrc = tile.dataset.fullSrc;
  if (!fullSrc) return;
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

// События переключателей и настроек
textOnlyBtn.addEventListener('click', () => {
  state.textOnly = !state.textOnly;
  localStorage.setItem('vk_text_only', state.textOnly ? '1' : '0');
  syncTextOnlyButton();
  if (state.rawPosts.length) {
    applyFilterAndRender();
  }
});

dom.toggleSettingsBtn.addEventListener('click', () => {
  const isOpen = controlsSpoiler.classList.contains('open');
  setSettingsOpen(!isOpen);
});

dom.saveTokenBtn.addEventListener('click', () => {
  const val = dom.tokenInput.value.trim();
  if (val) {
    localStorage.setItem('vk_service_token', val);
    setSettingsOpen(false);
    loadFeed({ append: false });
  }
});

function applyTagFilter() {
  const normalized = normalizeTag(tagInput.value);
  tagInput.value = normalized;
  state.tagFilter = normalized;
  localStorage.setItem(`vk_tag_filter_${state.domain}`, normalized);
  applyFilterAndRender();
}

applyTagBtn.addEventListener('click', applyTagFilter);

clearTagBtn.addEventListener('click', () => {
  tagInput.value = '';
  state.tagFilter = '';
  localStorage.removeItem(`vk_tag_filter_${state.domain}`);
  applyFilterAndRender();
});

tagInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') applyTagFilter();
});

dom.loadBtn.addEventListener('click', () => {
  setSettingsOpen(false);
  loadFeed({ append: false });
});

dom.refreshBtn.addEventListener('click', () => loadFeed({ append: false }));
loadMoreBtn.addEventListener('click', () => loadFeed({ append: true }));

dom.domainInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    setSettingsOpen(false);
    loadFeed({ append: false });
  }
});

// Инициализация при открытии страницы
(function init() {
  const savedDomain = localStorage.getItem('vk_saved_domain') || DEFAULT_DOMAIN;
  const savedToken = localStorage.getItem('vk_service_token') || '';
  const savedTag = localStorage.getItem(`vk_tag_filter_${savedDomain}`) || '';
  const savedTextOnly = localStorage.getItem('vk_text_only') === '1';

  state.domain = savedDomain;
  state.tagFilter = savedTag;
  state.textOnly = savedTextOnly;

  dom.domainInput.value = `https://vk.ru/${savedDomain}`;
  dom.tokenInput.value = savedToken;
  tagInput.value = savedTag;
  updateVkButton(savedDomain);
  updateFilterBadge();
  syncTextOnlyButton();

  if (!savedToken) {
    setSettingsOpen(true);
  } else {
    setSettingsOpen(false);
    loadFeed({ append: false });
  }
})();
