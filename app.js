const DEFAULT_DOMAIN = 'izhget';
const DEFAULT_TAG = '#срочно';
const DEFAULT_BRANCH = 'main';
const WORKFLOW_FILE = 'vk-watcher.yml';
const CONFIG_PATH = 'bot/config.json';
const POSTS_COUNT = 5;
const API_VERSION = '5.199';
const EMERGENCY_HOLD_MS = 1500;

const state = {
  domain: DEFAULT_DOMAIN,
  tagFilter: DEFAULT_TAG,
  textOnly: false,
  rawPosts: [],
  visiblePosts: [],
  offset: 0,
  totalCount: null,
  newestTimestamp: 0,
  lastSeenId: 0,
  groupName: 'Ижевский городской электротранспорт',
  screenName: DEFAULT_DOMAIN,
  botConfig: {
    enabled: true,
    domain: DEFAULT_DOMAIN,
    tag: DEFAULT_TAG,
    postsCount: POSTS_COUNT
  },
  botBusy: false
};

const dom = {
  groupTitle: document.getElementById('groupTitle'),
  groupSubtitle: document.getElementById('groupSubtitle'),
  refreshBtn: document.getElementById('refreshBtn'),
  mediaModeBtn: document.getElementById('mediaModeBtn'),
  toggleSettingsBtn: document.getElementById('toggleSettingsBtn'),
  settingsSpoiler: document.getElementById('settingsSpoiler'),
  domainInput: document.getElementById('domainInput'),
  loadBtn: document.getElementById('loadBtn'),
  tagInput: document.getElementById('tagInput'),
  applyTagBtn: document.getElementById('applyTagBtn'),
  clearTagBtn: document.getElementById('clearTagBtn'),
  tokenInput: document.getElementById('tokenInput'),
  saveTokenBtn: document.getElementById('saveTokenBtn'),
  ghRepoInput: document.getElementById('ghRepoInput'),
  ghBranchInput: document.getElementById('ghBranchInput'),
  ghTokenInput: document.getElementById('ghTokenInput'),
  saveGhBtn: document.getElementById('saveGhBtn'),
  ghStatusHint: document.getElementById('ghStatusHint'),
  botStateBadge: document.getElementById('botStateBadge'),
  botDomainInput: document.getElementById('botDomainInput'),
  botTagInput: document.getElementById('botTagInput'),
  botPostsCountInput: document.getElementById('botPostsCountInput'),
  saveBotConfigBtn: document.getElementById('saveBotConfigBtn'),
  toggleBotEnabledBtn: document.getElementById('toggleBotEnabledBtn'),
  dispatchWorkflowBtn: document.getElementById('dispatchWorkflowBtn'),
  emergencyStopBtn: document.getElementById('emergencyStopBtn'),
  emergencyFill: document.getElementById('emergencyFill'),
  emergencyLabel: document.getElementById('emergencyLabel'),
  botActionStatus: document.getElementById('botActionStatus'),
  errorBox: document.getElementById('errorBox'),
  statusText: document.getElementById('statusText'),
  activeFilterBadge: document.getElementById('activeFilterBadge'),
  lastUpdateText: document.getElementById('lastUpdateText'),
  feed: document.getElementById('feed'),
  loadMoreWrap: document.getElementById('loadMoreWrap'),
  loadMoreBtn: document.getElementById('loadMoreBtn'),
  lightbox: document.getElementById('lightbox'),
  lightboxImg: document.getElementById('lightboxImg')
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setupPwaManifest() {
  try {
    const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="42" fill="#1c1c1f"/><rect x="38" y="48" width="116" height="18" rx="6" fill="#e05a47"/><rect x="38" y="87" width="116" height="18" rx="6" fill="#ececef"/><rect x="38" y="126" width="76" height="18" rx="6" fill="#8e8e98"/></svg>`;
    const iconUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgIcon);

    const manifest = {
      name: 'ИжГЭТ — Срочно',
      short_name: 'ИжГЭТ',
      start_url: '.',
      scope: '.',
      display: 'standalone',
      background_color: '#141416',
      theme_color: '#141416',
      icons: [
        {
          src: iconUrl,
          sizes: '192x192',
          type: 'image/svg+xml',
          purpose: 'any maskable'
        }
      ]
    };

    const blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
    const manifestUrl = URL.createObjectURL(blob);

    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = manifestUrl;
    document.head.appendChild(link);
  } catch (_) {
    // Игнорируем ограничения браузера
  }
}

function setSettingsOpen(open) {
  dom.settingsSpoiler.hidden = !open;
  dom.toggleSettingsBtn.classList.toggle('active-toggle', open);
  if (open && hasGhCredentials()) {
    loadBotConfigFromGitHub({ silent: true });
  }
}

function syncMediaModeButton() {
  dom.mediaModeBtn.classList.toggle('active-toggle', state.textOnly);
  dom.mediaModeBtn.setAttribute('aria-pressed', String(state.textOnly));
  dom.mediaModeBtn.textContent = 'Только текст';
}

function normalizeSingleTag(raw) {
  const tokens = (raw || '')
    .trim()
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((part) => part.replace(/^#+/, '').trim())
    .filter(Boolean);

  if (!tokens.length) return '';
  return `#${tokens[0]}`;
}

function clampPostsCount(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return POSTS_COUNT;
  return Math.min(100, Math.max(1, Math.trunc(n)));
}

function matchesTagFilter(post, tag) {
  if (!tag) return true;
  const mainText = (post.text || '').toLowerCase();
  const repostText =
    post.copy_history && post.copy_history[0] && post.copy_history[0].text
      ? post.copy_history[0].text.toLowerCase()
      : '';
  return mainText.includes(tag) || repostText.includes(tag);
}

function parseDomain(raw) {
  let clean = (raw || '').trim();
  if (!clean) return DEFAULT_DOMAIN;
  clean = clean.replace(/^https?:\/\/(m\.)?(vk\.com|vk\.ru)\//i, '');
  clean = clean.replace(/^@/, '');
  clean = clean.split(/[/?#]/)[0];
  return clean || DEFAULT_DOMAIN;
}

function parseRepoSlug(raw) {
  const clean = (raw || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  return { owner: parts[0], repo: parts[1], slug: `${parts[0]}/${parts[1]}` };
}

function getGhSettings() {
  const repoRaw = (dom.ghRepoInput.value || localStorage.getItem('gh_repo_slug') || '').trim();
  const branchRaw = (dom.ghBranchInput.value || localStorage.getItem('gh_branch') || DEFAULT_BRANCH).trim() || DEFAULT_BRANCH;
  const tokenRaw = (dom.ghTokenInput.value || localStorage.getItem('gh_pat_token') || '').trim();
  const parsedRepo = parseRepoSlug(repoRaw);
  return {
    owner: parsedRepo ? parsedRepo.owner : '',
    repo: parsedRepo ? parsedRepo.repo : '',
    slug: parsedRepo ? parsedRepo.slug : repoRaw,
    branch: branchRaw,
    token: tokenRaw,
    validRepo: Boolean(parsedRepo)
  };
}

function hasGhCredentials() {
  const gh = getGhSettings();
  return Boolean(gh.validRepo && gh.token);
}

function encodeUtf8Base64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeUtf8Base64(b64) {
  const cleaned = String(b64 || '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function ghRequest(endpoint, { method = 'GET', body } = {}) {
  const gh = getGhSettings();
  if (!gh.validRepo) {
    throw new Error('Укажите репозиторий GitHub в формате owner/repo в настройках страницы.');
  }
  if (!gh.token) {
    throw new Error('Укажите GitHub Token в настройках страницы.');
  }

  const res = await fetch(`https://api.github.com${endpoint}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${gh.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  if (res.status === 204) {
    return null;
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!res.ok) {
    const err = new Error(data?.message || `GitHub API ошибка ${res.status}`);
    err.status = res.status;
    throw err;
  }

  return data;
}

function syncBotUi() {
  const cfg = state.botConfig;
  dom.botDomainInput.value = cfg.domain;
  dom.botTagInput.value = cfg.tag;
  dom.botPostsCountInput.value = String(cfg.postsCount);

  dom.botStateBadge.classList.remove('is-active', 'is-paused');
  if (cfg.enabled) {
    dom.botStateBadge.textContent = 'Статус: активен';
    dom.botStateBadge.classList.add('is-active');
    dom.toggleBotEnabledBtn.textContent = 'Поставить на паузу';
    dom.emergencyStopBtn.classList.remove('stopped');
    dom.emergencyLabel.textContent = 'СТОП — удерживайте 1.5 сек';
  } else {
    dom.botStateBadge.textContent = 'Статус: на паузе';
    dom.botStateBadge.classList.add('is-paused');
    dom.toggleBotEnabledBtn.textContent = 'Включить бота';
    dom.emergencyStopBtn.classList.add('stopped');
    dom.emergencyLabel.textContent = 'БОТ ОСТАНОВЛЕН (удержание 1.5 сек)';
  }
}

function setBotBusy(busy) {
  state.botBusy = busy;
  dom.saveBotConfigBtn.disabled = busy;
  dom.toggleBotEnabledBtn.disabled = busy;
  dom.dispatchWorkflowBtn.disabled = busy;
  dom.emergencyStopBtn.disabled = busy;
}

function setBotStatus(msg) {
  dom.botActionStatus.textContent = msg;
}

async function fetchConfigFileWithSha() {
  const gh = getGhSettings();
  const encodedBranch = encodeURIComponent(gh.branch);
  try {
    const file = await ghRequest(`/repos/${gh.owner}/${gh.repo}/contents/${CONFIG_PATH}?ref=${encodedBranch}`);
    const decoded = decodeUtf8Base64(file.content || '');
    const parsed = JSON.parse(decoded);
    return {
      sha: file.sha || null,
      config: {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        domain: parseDomain(parsed.domain || DEFAULT_DOMAIN),
        tag: normalizeSingleTag(parsed.tag ?? DEFAULT_TAG),
        postsCount: clampPostsCount(parsed.postsCount)
      }
    };
  } catch (err) {
    if (err && err.status === 404) {
      return {
        sha: null,
        config: { ...state.botConfig }
      };
    }
    throw err;
  }
}

async function writeBotConfigToGitHub(nextConfig, commitMessage) {
  const gh = getGhSettings();
  const normalized = {
    enabled: Boolean(nextConfig.enabled),
    domain: parseDomain(nextConfig.domain),
    tag: normalizeSingleTag(nextConfig.tag),
    postsCount: clampPostsCount(nextConfig.postsCount)
  };

  const payloadContent = encodeUtf8Base64(JSON.stringify(normalized, null, 2) + '\n');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await fetchConfigFileWithSha();
    try {
      await ghRequest(`/repos/${gh.owner}/${gh.repo}/contents/${CONFIG_PATH}`, {
        method: 'PUT',
        body: {
          message: commitMessage,
          content: payloadContent,
          branch: gh.branch,
          ...(current.sha ? { sha: current.sha } : {})
        }
      });
      state.botConfig = normalized;
      syncBotUi();
      return normalized;
    } catch (err) {
      if (err && err.status === 409 && attempt === 0) {
        continue;
      }
      throw err;
    }
  }

  return normalized;
}

async function loadBotConfigFromGitHub({ silent = false } = {}) {
  if (!hasGhCredentials()) {
    if (!silent) {
      setBotStatus('Укажите репозиторий и GitHub Token в настройках страницы.');
    }
    return;
  }

  setBotBusy(true);
  if (!silent) {
    setBotStatus('Читаю bot/config.json из GitHub...');
  }

  try {
    const fetched = await fetchConfigFileWithSha();
    state.botConfig = fetched.config;
    syncBotUi();
    setBotStatus(
      fetched.sha
        ? `Загружен bot/config.json (${state.botConfig.domain}, ${state.botConfig.tag || 'без тега'}, ${state.botConfig.postsCount} шт.)`
        : 'Файл bot/config.json ещё не создан — сохраните конфиг для создания.'
    );
  } catch (err) {
    if (!silent) {
      setBotStatus(`Ошибка чтения конфига: ${err.message}`);
    }
  } finally {
    setBotBusy(false);
  }
}

async function handleSaveBotConfig() {
  dom.errorBox.hidden = true;
  const candidate = {
    enabled: state.botConfig.enabled,
    domain: parseDomain(dom.botDomainInput.value),
    tag: normalizeSingleTag(dom.botTagInput.value),
    postsCount: clampPostsCount(dom.botPostsCountInput.value)
  };

  setBotBusy(true);
  setBotStatus('Сохраняю bot/config.json...');

  try {
    const gh = getGhSettings();
    const saved = await writeBotConfigToGitHub(candidate, 'chore(bot): update bot/config.json');
    if (saved.enabled) {
      await ghRequest(`/repos/${gh.owner}/${gh.repo}/actions/workflows/${WORKFLOW_FILE}/enable`, {
        method: 'PUT'
      }).catch(() => {});
    }
    setBotStatus(`Сохранено: ${saved.domain}, тег "${saved.tag || 'все'}", постов ${saved.postsCount}.`);
  } catch (err) {
    setBotStatus(`Ошибка сохранения: ${err.message}`);
    showError(`Не удалось сохранить настройки бота: ${err.message}`);
  } finally {
    setBotBusy(false);
  }
}

async function handleToggleBotEnabled() {
  dom.errorBox.hidden = true;
  const nextEnabled = !state.botConfig.enabled;
  const candidate = {
    ...state.botConfig,
    domain: parseDomain(dom.botDomainInput.value || state.botConfig.domain),
    tag: normalizeSingleTag(dom.botTagInput.value ?? state.botConfig.tag),
    postsCount: clampPostsCount(dom.botPostsCountInput.value || state.botConfig.postsCount),
    enabled: nextEnabled
  };

  setBotBusy(true);
  setBotStatus(nextEnabled ? 'Включаю бота...' : 'Ставлю бота на паузу...');

  try {
    const gh = getGhSettings();
    await writeBotConfigToGitHub(
      candidate,
      nextEnabled ? 'chore(bot): resume bot via config' : 'chore(bot): pause bot via config'
    );
    const wfEndpoint = nextEnabled ? 'enable' : 'disable';
    await ghRequest(`/repos/${gh.owner}/${gh.repo}/actions/workflows/${WORKFLOW_FILE}/${wfEndpoint}`, {
      method: 'PUT'
    }).catch(() => {});

    setBotStatus(nextEnabled ? 'Бот включён и готов к работе.' : 'Бот поставлен на паузу.');
  } catch (err) {
    setBotStatus(`Ошибка переключения: ${err.message}`);
    showError(`Ошибка изменения статуса бота: ${err.message}`);
  } finally {
    setBotBusy(false);
  }
}

async function handleDispatchWorkflow() {
  dom.errorBox.hidden = true;
  const gh = getGhSettings();

  setBotBusy(true);
  setBotStatus('Запускаю workflow вручную...');

  try {
    await ghRequest(`/repos/${gh.owner}/${gh.repo}/actions/workflows/${WORKFLOW_FILE}/enable`, {
      method: 'PUT'
    }).catch(() => {});

    await ghRequest(`/repos/${gh.owner}/${gh.repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: 'POST',
      body: { ref: gh.branch }
    });

    setBotStatus(`Запуск отправлен в ветку ${gh.branch}.`);
  } catch (err) {
    setBotStatus(`Ошибка запуска: ${err.message}`);
    showError(`Не удалось запустить workflow: ${err.message}`);
  } finally {
    setBotBusy(false);
  }
}

async function triggerEmergencyStop() {
  dom.errorBox.hidden = true;
  const candidate = {
    ...state.botConfig,
    domain: parseDomain(dom.botDomainInput.value || state.botConfig.domain),
    tag: normalizeSingleTag(dom.botTagInput.value ?? state.botConfig.tag),
    postsCount: clampPostsCount(dom.botPostsCountInput.value || state.botConfig.postsCount),
    enabled: false
  };

  setBotBusy(true);
  setBotStatus('АВАРИЙНЫЙ СТОП: останавливаю бота...');

  try {
    const gh = getGhSettings();
    await writeBotConfigToGitHub(candidate, 'emergency(bot): stop message flow via emergency button');
    await ghRequest(`/repos/${gh.owner}/${gh.repo}/actions/workflows/${WORKFLOW_FILE}/disable`, {
      method: 'PUT'
    }).catch(() => {});

    setBotStatus('АВАРИЙНЫЙ СТОП выполнен: enabled=false, workflow остановлен.');
  } catch (err) {
    setBotStatus(`Ошибка аварийного стопа: ${err.message}`);
    showError(`Ошибка при аварийной остановке: ${err.message}`);
  } finally {
    setBotBusy(false);
  }
}

function setupEmergencyHoldButton() {
  let holdStart = 0;
  let rafId = 0;
  let completed = false;
  let suppressNextClick = false;

  function setFill(percent) {
    const clamped = Math.max(0, Math.min(100, percent));
    dom.emergencyFill.style.width = `${clamped}%`;
  }

  function stopHold({ finished = false } = {}) {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    holdStart = 0;
    if (!finished) {
      setFill(0);
    } else {
      setTimeout(() => setFill(0), 250);
    }
  }

  function tick(now) {
    if (!holdStart || completed) return;
    const elapsed = now - holdStart;
    const progress = (elapsed / EMERGENCY_HOLD_MS) * 100;
    setFill(progress);

    if (elapsed >= EMERGENCY_HOLD_MS) {
      completed = true;
      suppressNextClick = true;
      setFill(100);
      stopHold({ finished: true });
      triggerEmergencyStop().finally(() => {
        completed = false;
      });
      return;
    }

    rafId = requestAnimationFrame(tick);
  }

  dom.emergencyStopBtn.addEventListener('pointerdown', (e) => {
    if (state.botBusy || e.button > 0) return;
    completed = false;
    suppressNextClick = false;
    holdStart = performance.now();
    try {
      dom.emergencyStopBtn.setPointerCapture(e.pointerId);
    } catch (_) {
      // Игнорируем если захват недоступен
    }
    rafId = requestAnimationFrame(tick);
  });

  function cancelIfActive() {
    if (holdStart && !completed) {
      stopHold({ finished: false });
    }
  }

  dom.emergencyStopBtn.addEventListener('pointerup', cancelIfActive);
  dom.emergencyStopBtn.addEventListener('pointercancel', cancelIfActive);
  dom.emergencyStopBtn.addEventListener('lostpointercapture', cancelIfActive);

  dom.emergencyStopBtn.addEventListener('click', (e) => {
    if (suppressNextClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextClick = false;
    }
  });
}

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
      reject(new Error('Таймаут ответа от VK API. Проверьте сеть или ключ.'));
    }, 12000);

    function cleanup() {
      clearTimeout(timeout);
      delete window[callbackName];
      if (script.parentNode) script.parentNode.removeChild(script);
    }

    window[callbackName] = (data) => {
      cleanup();
      if (data && data.error) {
        reject(new Error(`Ошибка ВК (${data.error.error_code}): ${data.error.error_msg}`));
      } else if (data && data.response) {
        resolve(data.response);
      } else {
        reject(new Error('Пустой ответ от VK API.'));
      }
    };

    script.onerror = () => {
      cleanup();
      reject(new Error('Не удалось загрузить ответ от api.vk.com.'));
    };

    script.src = `https://api.vk.com/method/${method}?${query.toString()}`;
    document.body.appendChild(script);
  });
}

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

function getBestPhotoUrl(photo) {
  if (!photo || !photo.sizes) return null;
  const priority = ['w', 'z', 'y', 'x', 'r', 'q', 'p', 'm', 's'];
  for (const type of priority) {
    const found = photo.sizes.find((s) => s.type === type);
    if (found) return found.url;
  }
  return photo.sizes[photo.sizes.length - 1]?.url || null;
}

function formatDate(unixTime) {
  const date = new Date(unixTime * 1000);
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit'
  });
}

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

function getPhotoGridClass(count) {
  if (count <= 1) return 'count-1';
  if (count === 2) return 'count-2';
  if (count === 3) return 'count-3';
  if (count === 4) return 'count-4';
  return 'count-5plus';
}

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
      const safeUrl = escapeHtml(url);
      html += `
        <div class="photo-tile" data-full-src="${safeUrl}">
          <img class="att-photo" src="${safeUrl}" loading="lazy" alt="Вложение" />
        </div>
      `;
    });
    html += '</div>';
  }

  if (links.length) {
    html += '<div class="link-attachments">';
    links.forEach((link) => {
      const safeHref = escapeHtml(link.url || '');
      const safeTitle = escapeHtml(link.title || link.url || '');
      const safeCap = escapeHtml(link.caption || 'Внешняя ссылка');
      html += `
        <a class="att-link" href="${safeHref}" target="_blank" rel="noopener">
          ${safeTitle}
          <span>${safeCap}</span>
        </a>
      `;
    });
    html += '</div>';
  }

  return html;
}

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

function updateFilterBadge() {
  if (state.tagFilter) {
    dom.activeFilterBadge.textContent = `тег: ${state.tagFilter}`;
    dom.activeFilterBadge.hidden = false;
  } else {
    dom.activeFilterBadge.textContent = '';
    dom.activeFilterBadge.hidden = true;
  }
}

function updateHeaderAndLoadMore() {
  updateFilterBadge();

  dom.groupTitle.textContent = state.groupName || 'Ижевский городской электротранспорт';
  dom.groupSubtitle.textContent = `vk.ru/${state.screenName || state.domain}`;

  const hasMoreOnWall =
    state.totalCount === null ? state.rawPosts.length > 0 : state.offset < state.totalCount;

  dom.loadMoreWrap.hidden = !hasMoreOnWall;
  dom.loadMoreBtn.textContent = state.tagFilter
    ? `↓ Ещё ${POSTS_COUNT} (поиск ${state.tagFilter})`
    : `↓ Ещё ${POSTS_COUNT} постов`;
}

function applyFilterAndRender() {
  state.visiblePosts = state.rawPosts.filter((p) => matchesTagFilter(p, state.tagFilter));

  if (!state.visiblePosts.length) {
    const emptyText = state.tagFilter
      ? `Нет постов с тегом <b>${escapeHtml(state.tagFilter)}</b> в загруженной части. Нажмите «Ещё», чтобы поискать глубже.`
      : 'В этом сообществе пока нет открытых записей.';
    dom.feed.innerHTML = `<div class="post">${emptyText}</div>`;
  } else {
    dom.feed.innerHTML = state.visiblePosts.map(renderPostCard).join('');
  }

  updateHeaderAndLoadMore();
  dom.statusText.textContent = '';
}

function setLoadingState(loading) {
  dom.refreshBtn.disabled = loading;
  dom.loadBtn.disabled = loading;
  dom.loadMoreBtn.disabled = loading;
  dom.applyTagBtn.disabled = loading;
  dom.clearTagBtn.disabled = loading;
  if (loading) {
    dom.loadMoreBtn.textContent = 'Загрузка...';
  }
}

async function loadFeed({ append = false } = {}) {
  dom.errorBox.hidden = true;
  dom.errorBox.textContent = '';

  const domain = parseDomain(dom.domainInput.value);
  dom.domainInput.value = `https://vk.ru/${domain}`;
  localStorage.setItem('vk_saved_domain', domain);

  const token = localStorage.getItem('vk_service_token') || dom.tokenInput.value.trim();
  if (!token) {
    setSettingsOpen(true);
    dom.statusText.textContent = 'Нужен ключ ВК';
    showError('Укажите сервисный ключ доступа ВК в настройках и нажмите «Сохранить».');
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
  dom.statusText.textContent = append ? `Догрузка ${domain}...` : `Загрузка ${domain}...`;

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
      state.groupName = groupInfo.name || 'Ижевский городской электротранспорт';
      state.screenName = groupInfo.screen_name || domain;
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
      dom.loadMoreWrap.hidden = true;
    }

    dom.lastUpdateText.textContent =
      'Обновлено в ' +
      new Date().toLocaleTimeString('ru-RU', {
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

dom.mediaModeBtn.addEventListener('click', () => {
  state.textOnly = !state.textOnly;
  localStorage.setItem('vk_text_only', state.textOnly ? '1' : '0');
  syncMediaModeButton();
  if (state.rawPosts.length) {
    applyFilterAndRender();
  }
});

dom.toggleSettingsBtn.addEventListener('click', () => {
  setSettingsOpen(dom.settingsSpoiler.hidden);
});

dom.saveTokenBtn.addEventListener('click', () => {
  const val = dom.tokenInput.value.trim();
  if (val) {
    localStorage.setItem('vk_service_token', val);
    setSettingsOpen(false);
    loadFeed({ append: false });
  }
});

dom.saveGhBtn.addEventListener('click', () => {
  const parsed = parseRepoSlug(dom.ghRepoInput.value);
  const branch = (dom.ghBranchInput.value || DEFAULT_BRANCH).trim() || DEFAULT_BRANCH;
  const token = dom.ghTokenInput.value.trim();

  if (!parsed) {
    dom.ghStatusHint.textContent = 'Укажите репозиторий в формате owner/repo';
    return;
  }

  dom.ghRepoInput.value = parsed.slug;
  dom.ghBranchInput.value = branch;
  localStorage.setItem('gh_repo_slug', parsed.slug);
  localStorage.setItem('gh_branch', branch);
  if (token) {
    localStorage.setItem('gh_pat_token', token);
  } else {
    localStorage.removeItem('gh_pat_token');
  }

  dom.ghStatusHint.textContent = token
    ? `Сохранено (${parsed.slug} @ ${branch}). Загружаю конфиг бота...`
    : 'Репозиторий сохранён, но токен пуст.';

  if (token) {
    loadBotConfigFromGitHub({ silent: false });
  }
});

dom.saveBotConfigBtn.addEventListener('click', handleSaveBotConfig);
dom.toggleBotEnabledBtn.addEventListener('click', handleToggleBotEnabled);
dom.dispatchWorkflowBtn.addEventListener('click', handleDispatchWorkflow);

function applyTagFilter() {
  const normalized = normalizeSingleTag(dom.tagInput.value);
  dom.tagInput.value = normalized;
  state.tagFilter = normalized;
  localStorage.setItem(`vk_tag_filter_${state.domain}`, normalized);
  applyFilterAndRender();
}

dom.applyTagBtn.addEventListener('click', applyTagFilter);

dom.clearTagBtn.addEventListener('click', () => {
  dom.tagInput.value = '';
  state.tagFilter = '';
  localStorage.setItem(`vk_tag_filter_${state.domain}`, '');
  applyFilterAndRender();
});

dom.tagInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') applyTagFilter();
});

dom.loadBtn.addEventListener('click', () => {
  setSettingsOpen(false);
  loadFeed({ append: false });
});

dom.refreshBtn.addEventListener('click', () => loadFeed({ append: false }));
dom.loadMoreBtn.addEventListener('click', () => loadFeed({ append: true }));

dom.domainInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    setSettingsOpen(false);
    loadFeed({ append: false });
  }
});

(function init() {
  setupPwaManifest();
  setupEmergencyHoldButton();

  const savedDomain = localStorage.getItem('vk_saved_domain') || DEFAULT_DOMAIN;
  const savedToken = localStorage.getItem('vk_service_token') || '';
  const tagKey = `vk_tag_filter_${savedDomain}`;
  const savedTag = localStorage.getItem(tagKey);
  const initialTag = savedTag !== null ? normalizeSingleTag(savedTag) : DEFAULT_TAG;
  const savedTextOnly = localStorage.getItem('vk_text_only') === '1';

  const savedGhRepo = localStorage.getItem('gh_repo_slug') || '';
  const savedGhBranch = localStorage.getItem('gh_branch') || DEFAULT_BRANCH;
  const savedGhToken = localStorage.getItem('gh_pat_token') || '';

  state.domain = savedDomain;
  state.tagFilter = initialTag;
  state.textOnly = savedTextOnly;
  state.botConfig.domain = savedDomain;
  state.botConfig.tag = initialTag || DEFAULT_TAG;

  dom.domainInput.value = `https://vk.ru/${savedDomain}`;
  dom.tokenInput.value = savedToken;
  dom.tagInput.value = initialTag;
  dom.ghRepoInput.value = savedGhRepo;
  dom.ghBranchInput.value = savedGhBranch;
  dom.ghTokenInput.value = savedGhToken;

  syncBotUi();
  updateFilterBadge();
  syncMediaModeButton();

  if (!savedToken) {
    setSettingsOpen(true);
  } else {
    setSettingsOpen(false);
    loadFeed({ append: false });
  }
})();
