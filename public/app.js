import { api } from './api.js?v=3';
import { escapeHtml, mountTree } from './tree.js?v=3';
import { treeSvg } from './export.js?v=3';

const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modal-content');
const toasts = document.querySelector('#toast-region');

const state = { tree: null, selected: null, filter: '', controls: null, user: null, sessionChecked: false, cleanupVisual: null, viewMode: 'graph', treeView: null };

const icons = {
  tree: `<svg viewBox="0 0 36 44" fill="none" aria-hidden="true"><path d="M18 42V15M18 22 8 13M18 28l11-10M18 14 12 5M18 15l7-11M18 15 18 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M4 41h28" stroke="currentColor" stroke-width="1.7"/></svg>`
};

function header(active = '') {
  const account = state.user
    ? `<span class="nav-user">${escapeHtml(state.user.display_name)}</span><button class="nav-signout" data-logout>Выйти</button>`
    : `<a class="nav-signin" href="/signin" data-link>Войти</a><a class="nav-cta" href="/signup" data-link>Регистрация</a>`;
  return `<header class="site-header">
    <a class="brand" href="/" data-link><span class="brand__mark">${icons.tree}</span><span>Древо</span></a>
    <nav class="site-nav" aria-label="Основная навигация">
      <a href="/" data-link ${active === 'home' ? 'aria-current="page"' : ''}>Главная</a>
      ${state.user ? `<a class="nav-cta" href="/tree" data-link ${active === 'tree' ? 'aria-current="page"' : ''}>Моё древо</a>` : ''}
      ${account}
    </nav>
  </header>`;
}

function initials(person) { return `${person.first_name?.[0] || ''}${person.last_name?.[0] || ''}`.toUpperCase(); }
function dateYear(value) { return value?.slice(0, 4) || 'год неизвестен'; }
function lifeYears(person) {
  const birth = dateYear(person.birth_date);
  return person.life_status === 'deceased' ? `${birth} — ${dateYear(person.death_date)}` : `род. ${birth}`;
}
function fullDate(value, text) {
  if (text) return text;
  if (!value) return 'Не указано';
  const parts = value.split('-');
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return new Intl.DateTimeFormat('ru-RU', { year: 'numeric', month: 'long' }).format(new Date(`${value}-01T00:00:00`));
  return new Intl.DateTimeFormat('ru-RU', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(`${value}T00:00:00`));
}

function toast(message, error = false) {
  const item = document.createElement('div'); item.className = `toast${error ? ' is-error' : ''}`; item.textContent = message; item.setAttribute('role', error ? 'alert' : 'status');
  toasts.append(item); setTimeout(() => item.remove(), 5000);
}

function navigate(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  route().catch(showError);
}

const registrationRequired = '/signup?from=archive';

function showLoading() { app.innerHTML = `${header()}<main class="loading"><div><div class="loading__ring"></div><p>Собираем семейную историю…</p></div></main>`; }
function showError(error) { console.error(error); app.innerHTML = `${header()}<main class="error-page"><div><span class="eyebrow">Произошла ошибка</span><h1>${escapeHtml(error.message)}</h1><p>Попробуйте ещё раз или вернитесь на главную.</p><a class="btn btn--primary" href="/" data-link>Вернуться на главную</a></div></main>`; }

async function dashboardPage() {
  showLoading();
  const summary = await api.summary();
  if (location.pathname !== '/') return;
  const name = state.user.display_name.split(' ')[0];
  app.innerHTML = `<div class="shell dashboard-shell">${header('home')}<main class="dashboard" id="main-content">
    <div class="dashboard-heading"><div><p class="eyebrow">Личное пространство</p><h1>${escapeHtml(name)}, ваша семейная история здесь</h1><p>Продолжите архив или добавьте то, что узнали о родных.</p></div><a class="btn btn--primary" href="/tree" data-link>Открыть древо <span aria-hidden="true">↗</span></a></div>
    <div class="archive-grid"><section class="archive-cover"><div><p class="eyebrow">Семейный архив</p><h2>${escapeHtml(summary.tree.title)}</h2><p>${escapeHtml(summary.tree.description || 'У каждой семьи есть история, которую важно сохранить.')}</p></div><a href="/tree" class="cover-link" data-link>Исследовать древо <span aria-hidden="true">→</span></a></section>
      <section class="archive-statistics" aria-label="Содержимое архива">${[['Люди',summary.persons],['Родственные связи',summary.relationships],['События',summary.events],['Материалы',summary.media]].map(([label,count]) => `<div><strong>${count}</strong><span>${label}</span></div>`).join('')}</section></div>
    <section class="quick-actions" aria-label="Быстрые действия"><button id="dashboard-add"><span class="action-icon" aria-hidden="true">＋</span><span><strong>Добавить человека</strong><small>Имя, даты и воспоминания</small></span><span aria-hidden="true">↗</span></button><button id="dashboard-import"><span class="action-icon" aria-hidden="true">≡</span><span><strong>Добавить из текста</strong><small>Разобрать и проверить историю</small></span><span aria-hidden="true">↗</span></button><button id="dashboard-settings"><span class="action-icon" aria-hidden="true">⚙</span><span><strong>Настроить архив</strong><small>Название и описание</small></span><span aria-hidden="true">↗</span></button></section>
    <div class="dashboard-bottom"><section><div class="section-heading"><h2>Люди вашего архива</h2><a href="/tree" data-link>Все люди →</a></div><div class="recent-people">${summary.recent.length ? summary.recent.map((p) => `<a href="/person/${p.id}" data-link><span class="mini-avatar">${escapeHtml(initials(p))}</span><span><strong>${escapeHtml([p.first_name,p.middle_name,p.last_name].filter(Boolean).join(' '))}</strong><small>${escapeHtml(p.occupation || p.birth_date || 'Дополните историю человека')}</small></span><span aria-hidden="true">→</span></a>`).join('') : '<p class="muted">Здесь появятся люди, которых вы добавите в древо.</p>'}</div></section>
      <aside class="archive-note"><h2>Что спросить у родных</h2><p>Где жили ваши родители? Как познакомились бабушка и дедушка? Какие семейные традиции хочется продолжить?</p><p>Сохраните рассказ в биографии человека, а важные даты — в событиях.</p><a href="/tree" data-link>Перейти к архиву →</a></aside></div>
    </main><footer class="site-footer"><span>Древо · ваш семейный архив</span><span>Данные доступны вашему аккаунту</span></footer></div>`;
  const withTree = async (action) => { try { await loadTree(true); action(); } catch (error) { toast(error.message, true); } };
  document.querySelector('#dashboard-add').onclick = () => withTree(() => personModal(null, async () => { state.tree = null; await dashboardPage(); }));
  document.querySelector('#dashboard-import').onclick = () => withTree(importModal);
  document.querySelector('#dashboard-settings').onclick = () => withTree(treeSettings);
}

function treeSettings() {
  openModal(`<form class="modal__body" id="tree-settings"><div class="modal__head"><div><p class="eyebrow">Ваш архив</p><h2>Название и описание</h2></div><button type="button" class="icon-btn" data-close aria-label="Закрыть">×</button></div><div class="field"><label for="tree-title">Название древа</label><input id="tree-title" name="title" value="${escapeHtml(state.tree.title)}" required maxlength="120"></div><div class="field"><label for="tree-description">Описание</label><textarea id="tree-description" name="description" rows="4" maxlength="2000">${escapeHtml(state.tree.description)}</textarea></div><div id="form-error"></div><div class="form-actions"><button type="button" class="btn btn--soft" data-close>Отмена</button><button class="btn btn--primary" type="submit">Сохранить настройки</button></div></form>`);
  document.querySelector('#tree-settings').onsubmit = async (event) => {
    event.preventDefault(); const button = event.submitter; button.disabled = true;
    try {
      await api.updateTree(Object.fromEntries(new FormData(event.currentTarget)));
      modal.close(); await loadTree(true);
      if (location.pathname === '/') await dashboardPage(); else renderTreePage();
      toast('Настройки архива сохранены');
    } catch (error) { formError(error); button.disabled = false; }
  };
}

async function homePage() {
  if (state.user) return dashboardPage();
  document.title = 'Древо — семейный архив';
  app.innerHTML = `<div class="shell">${header('home')}<main class="landing">
    <section class="landing-hero"><div class="landing-copy"><p class="eyebrow">Семейный архив</p><h1>Сохраните историю своей семьи</h1><p>Соберите родных в одном древе. Запишите воспоминания, добавьте фотографии и передайте семейную историю следующим поколениям.</p><div class="hero__actions">${state.user ? '<a class="btn btn--gold" href="/tree" data-link>Открыть моё древо</a>' : '<a class="btn btn--gold" href="/signup" data-link>Создать аккаунт</a><a class="btn btn--ghost" href="/signin" data-link>Войти</a>'}</div></div>
    <div class="family-preview" aria-label="Пример семейного древа"><div class="preview-pair"><div class="preview-person"><span>АВ</span><strong>Алексей</strong><small>1938—2016</small></div><div class="preview-person"><span>НВ</span><strong>Нина</strong><small>1941</small></div></div><div class="preview-connector"></div><div class="preview-person preview-child"><span>СВ</span><strong>Сергей</strong><small>1964</small></div><p>Каждое имя — часть вашей истории</p></div></section>
    <section class="demo-notice" role="note" aria-label="Предупреждение о тестовых данных"><strong>Учебный демонстрационный проект.</strong><span>Не добавляйте реальные персональные данные: записи сохраняются на сервере. Используйте вымышленные сведения и тестовый email. Сервис предоставляется «как есть»; сохранность и постоянная доступность данных не гарантируются. Команда проекта не отвечает за их утрату в пределах, допускаемых законом.</span></section>
    <section class="landing-features" aria-label="Возможности"><article><h2>Люди и связи</h2><p>Добавляйте родных, связывайте поколения и исследуйте древо с помощью поиска и масштабирования.</p></article><article><h2>Жизнь в деталях</h2><p>Биографии, памятные события, фотографии, аудио и документы рядом с карточкой человека.</p></article><article><h2>Сохранение и печать</h2><p>Скачайте древо как SVG или GEDCOM. Откройте версию для печати и сохраните её в PDF.</p></article></section>
    <section class="landing-start"><h2>Начните с одного человека</h2><p>LLM-разбор предназначен для учебной демонстрации на бесплатной модели OpenRouter. Используйте только вымышленные сведения: текст может сохраняться и использоваться провайдером для обучения.</p><p>Достаточно имени. Даты, воспоминания и родственников можно добавить позже.</p><a class="btn btn--primary" href="${state.user ? '/tree' : '/signup'}" data-link>${state.user ? 'Перейти к древу' : 'Создать семейный архив'}</a></section></main><footer class="site-footer"><span>Древо · семейный архив</span><span>Online family tree</span></footer></div>`;
}

const importExample = 'Ольга Иванова | 1941 | Томск\nИван Иванов | 1964 | Новосибирск\nОльга Иванова -> Иван Иванов';

function importModal() {
  let draft = null;
  let requestId = crypto.randomUUID();
  openModal(`<form id="import-form" class="modal__body"><div class="modal__head"><h2>Добавить из текста</h2><button type="button" class="icon-btn" data-close aria-label="Закрыть">×</button></div>
    <p>Одна персона в строке. Формат — Имя Фамилия | дата | место | биография. Для связей используйте → как -> (родитель), &lt;-&gt; (супруги), ~ (брат/сестра). Укажите обе персоны отдельными строками.</p>
    <div class="field"><label for="import-mode">Способ разбора</label><select id="import-mode"><option value="template">По шаблону на сервере</option><option value="ai">Свободный рассказ через LLM API</option></select></div>
    <p id="ai-notice" role="note" hidden><strong>Учебный тестовый режим — только вымышленные данные.</strong> Используется бесплатная модель через OpenRouter для демонстрации проекта. Отправленный текст может сохраняться провайдером и использоваться для обучения. Не вводите имена и сведения о реальных людях, контакты и семейные секреты. Для реальных данных нужна отдельно настроенная модель с подходящими условиями обработки. Бесплатный сервис может отвечать медленно или быть недоступен.</p>
    <div class="field"><label for="import-source">Семейная история</label><textarea id="import-source" aria-describedby="ai-notice" required maxlength="20000" rows="7">${escapeHtml(importExample)}</textarea></div>
    <div id="import-preview"></div><div id="form-error"></div><div class="form-actions"><button type="submit" class="btn btn--soft" id="parse-text">Разобрать</button><button type="button" class="btn btn--primary" id="confirm-import" disabled>Подтвердить добавление</button></div></form>`);
  const confirm = document.querySelector('#confirm-import');
  const form = document.querySelector('#import-form');
  const reset = () => { requestId = crypto.randomUUID(); draft = null; confirm.disabled = true; document.querySelector('#import-preview').replaceChildren(); };
  document.querySelector('#import-source').oninput = reset;
  document.querySelector('#import-mode').onchange = (event) => { reset(); document.querySelector('#ai-notice').hidden = event.target.value !== 'ai'; };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const source = document.querySelector('#import-source');
    const mode = document.querySelector('#import-mode');
    source.disabled = true; mode.disabled = true;
    const button = document.querySelector('#parse-text');
    button.disabled = true; button.textContent = 'Разбираем…'; confirm.disabled = true;
    try {
      requestId = crypto.randomUUID();
      draft = await api.previewImport({ text: document.querySelector('#import-source').value, mode: document.querySelector('#import-mode').value });
      document.querySelector('#import-preview').innerHTML = `<h3>Проверьте перед сохранением</h3><ul>${draft.persons.map((p) => `<li>${escapeHtml([p.first_name,p.middle_name,p.last_name].filter(Boolean).join(' '))} — ${escapeHtml(p.birth_date || 'дата неизвестна')}</li>`).join('')}</ul><p>Связей — ${draft.relationships.length}. Новые данные будут добавлены к текущему древу.</p><ul>${draft.relationships.map((r) => `<li>${escapeHtml(draft.persons[r.from].first_name)} → ${escapeHtml(draft.persons[r.to].first_name)} · ${({parent:'родитель',spouse:'супруги',sibling:'брат/сестра'})[r.type]}</li>`).join('')}</ul>`;
      document.querySelector('#form-error').replaceChildren(); confirm.disabled = false;
      document.querySelector('#import-preview').setAttribute('tabindex','-1'); document.querySelector('#import-preview').focus();
    } catch (error) { formError(error); } finally { button.disabled = false; source.disabled = false; mode.disabled = false; button.textContent = 'Разобрать'; }
  };
  confirm.onclick = async () => {
    if (!draft) return;
    confirm.disabled = true; document.querySelector('#parse-text').disabled = true;
    try { await api.confirmImport({ draft, request_id: requestId }); modal.close(); state.selected = null; await loadTree(true); if (location.pathname === '/tree') renderTreePage(); else await dashboardPage(); toast('История добавлена в древо'); }
    catch (error) { formError(error); confirm.disabled = false; document.querySelector('#parse-text').disabled = false; }
  };
}

function exportModal() {
  openModal(`<div class="modal__body"><div class="modal__head"><h2>Экспорт древа</h2><button type="button" class="icon-btn" data-close aria-label="Закрыть">×</button></div><p>SVG сохраняет граф для просмотра и печати. GEDCOM 5.5.1 переносит основные сведения и семейные связи в генеалогические программы.</p><div class="form-actions"><button id="save-svg" class="btn btn--primary">Скачать SVG</button><a class="btn btn--soft" href="/api/export/gedcom" download>Скачать GEDCOM</a><a class="btn btn--soft" href="/print" target="_blank" rel="noopener">Печать / PDF</a></div></div>`);
  document.querySelector('#save-svg').onclick = () => {
    const url = URL.createObjectURL(new Blob([treeSvg(state.tree)], { type: 'image/svg+xml;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'family-tree.svg'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
}

async function printPage() {
  await loadTree();
  app.innerHTML = `<main class="print-page"><div class="print-controls"><a href="/tree" data-link>← Вернуться к древу</a><button id="print" class="btn btn--primary">Печать / Сохранить PDF</button><p>В диалоге печати выберите альбомную ориентацию и «Сохранить как PDF».</p></div><h1>${escapeHtml(state.tree.title)}</h1>${treeSvg(state.tree)}</main>`;
  document.querySelector('#print').onclick = () => window.print();
}

async function ensureSession() {
  if (state.sessionChecked) return state.user;
  try { state.user = (await api.me()).user; }
  catch (error) { if (error.code !== 'UNAUTHORIZED') console.warn(error); state.user = null; }
  state.sessionChecked = true;
  return state.user;
}

function authPage(mode) {
  const signup = mode === 'signup';
  const archive = new URLSearchParams(location.search).get('from') === 'archive';
  document.title = `${signup ? 'Регистрация' : 'Вход'} — Древо`;
  app.innerHTML = `<div class="shell auth-shell">${header()}
    <main class="auth-page">
      <section class="auth-visual" aria-hidden="true"><div class="auth-visual__rings"></div><div class="auth-tree"><span class="auth-tree__trunk"></span><i></i><i></i><i></i><i></i><i></i></div><div class="auth-quote">«Пока мы помним имена,<br>история продолжается»</div></section>
      <section class="auth-form-wrap"><form id="auth-form" class="auth-form">
        <div class="eyebrow">${signup ? 'Новый семейный архив' : 'Возвращение к корням'}</div>
        <h1>${signup ? 'Создайте своё древо' : 'С возвращением'}</h1>
        <p>${signup && archive ? 'Чтобы открыть древо, создайте аккаунт или войдите в существующий.' : signup ? 'Ваше личное пространство для семейных историй, событий и медиа.' : 'Войдите, чтобы продолжить семейную историю.'}</p>
        ${signup ? '<div class="demo-notice demo-notice--form" role="note"><strong>Только тестовые данные</strong><span>Не вводите реальные сведения о себе и родственниках: аккаунт и записи сохраняются на сервере. Используйте вымышленные имена и тестовый email. Сохранность данных не гарантируется; ответственность за их утрату ограничена в пределах, допускаемых законом.</span></div>' : ''}
        ${signup ? `<div class="field"><label for="display_name">Ваше имя</label><input id="display_name" name="display_name" autocomplete="name" required minlength="2" maxlength="80" placeholder="Анна Воронцова"></div>` : ''}
        <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required placeholder="name@example.ru"></div>
        <div class="field"><label for="password">Пароль</label><div class="password-field"><input id="password" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8" maxlength="128" placeholder="Не менее 8 символов"><button type="button" id="toggle-password" aria-label="Показать пароль">◉</button></div></div>
        ${signup ? '<div class="password-hint">От 8 до 128 символов. Длинную фразу легче запомнить.</div>' : ''}
        <div id="form-error"></div><button class="btn btn--primary auth-submit" type="submit">${signup ? 'Создать аккаунт' : 'Войти в архив'}</button>
        <div class="auth-switch">${signup ? 'Уже есть аккаунт?' : 'Ещё нет аккаунта?'} <a href="/${signup ? 'signin' : 'signup'}" data-link>${signup ? 'Войти' : 'Создать'}</a></div>
      </form></section>
    </main></div>`;
  const password = document.querySelector('#password');
  document.querySelector('#toggle-password').addEventListener('click', (event) => { password.type = password.type === 'password' ? 'text' : 'password'; event.currentTarget.textContent = password.type === 'password' ? '◉' : '○'; event.currentTarget.setAttribute('aria-label', password.type === 'password' ? 'Показать пароль' : 'Скрыть пароль'); });
  document.querySelector('#auth-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const button = event.submitter; button.disabled = true; button.textContent = signup ? 'Создаём древо…' : 'Проверяем…';
    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));
      const result = signup ? await api.signup(data) : await api.signin(data);
      state.user = result.user; state.sessionChecked = true; state.tree = null;
      toast(signup ? 'Аккаунт создан. Добро пожаловать!' : 'Вы вошли в семейный архив'); navigate('/', true);
    } catch (error) { formError(error); button.disabled = false; button.textContent = signup ? 'Создать аккаунт' : 'Войти в архив'; }
  });
}

async function loadTree(refresh = false) {
  if (!state.tree || refresh) state.tree = await api.tree();
  return state.tree;
}

async function treePage() {
  document.title = 'Семейное древо — Древо'; showLoading();
  try { await loadTree(true); if (location.pathname === '/tree') renderTreePage(); } catch (error) { if (error.code === 'UNAUTHORIZED') { state.user = null; state.sessionChecked = true; navigate('/signin'); } else showError(error); }
}

function renderTreePage() {
  state.controls?.dispose?.();
  const tree = state.tree;
  app.innerHTML = `<div class="shell studio-shell">${header('tree')}<main class="app-page" id="main-content">
    <aside class="app-sidebar" aria-label="Люди в архиве"><div class="sidebar-intro"><p class="eyebrow">Ваш архив</p><h2>${escapeHtml(tree.title)}</h2><p class="tree-meta">${tree.persons.length} персон · ${tree.relationships.length} связей</p></div>
    <button class="btn btn--primary" id="add-person">Добавить персону</button><div class="sidebar-section-title">Люди в древе</div><div class="people-list">${tree.persons.map(personListItem).join('')}</div></aside>
    <section class="tree-workspace" aria-label="Семейное древо"><div class="studio-toolbar">
      <div class="studio-title"><h1>Семейное древо</h1><button class="text-button" id="edit-tree" aria-label="Изменить название и описание древа">Настроить архив</button></div>
      <div class="studio-search"><label class="sr-only" for="person-search">Поиск персоны</label><input id="person-search" type="search" placeholder="Найти человека по имени" value="${escapeHtml(state.filter)}"><span id="search-count" role="status"></span></div>
      <div class="studio-actions"><button id="toolbar-add" class="btn btn--primary btn--small">Добавить человека</button><button id="add-relationship" class="btn btn--soft btn--small">Создать связь</button><button id="import-text" class="btn btn--soft btn--small">Из текста</button><button id="export-tree" class="btn btn--soft btn--small">Экспорт</button></div>
    </div>
    <div class="view-bar"><div class="view-tabs" role="group" aria-label="Представление архива"><button id="graph-view" aria-pressed="${state.viewMode === 'graph'}">Граф</button><button id="list-view" aria-pressed="${state.viewMode === 'list'}">Список</button></div><div class="zoom-controls" aria-label="Масштаб графа"><button id="fit-tree" title="Поместить всё древо">Всё древо</button><button id="zoom-out" aria-label="Уменьшить масштаб">−</button><output id="zoom-value" aria-label="Текущий масштаб">100%</output><button id="zoom-in" aria-label="Увеличить масштаб">+</button></div></div>
    <div class="tree-stage"><div id="tree-viewport" class="tree-viewport" tabindex="0" role="region" aria-label="Полотно древа" aria-describedby="tree-help"></div><div id="selection-slot"></div></div>
    <div class="tree-foot"><div class="tree-legend"><span>— Родитель</span><span>┄ Супруги</span><span>·· Братья и сёстры</span></div><details><summary>Как управлять древом</summary><p id="tree-help">Перетаскивайте полотно мышью или пальцем. Колесо и кнопки + / − меняют масштаб. Сфокусируйте полотно клавишей Tab, используйте стрелки для перемещения, 0 — для всего древа. Режим «Список» позволяет работать с людьми без графа.</p></details></div>
    </section></main></div>`;
  document.querySelector('#person-search').oninput = (event) => {
    state.filter = event.target.value;
    state.selected = null;
    state.treeView = null;
    drawTreeView();
  };
  document.querySelector('#add-person').onclick = () => personModal();
  document.querySelector('#toolbar-add').onclick = () => personModal();
  document.querySelector('#add-relationship').onclick = relationshipModal;
  document.querySelector('#import-text').onclick = importModal;
  document.querySelector('#export-tree').onclick = exportModal;
  document.querySelector('#edit-tree').onclick = treeSettings;
  document.querySelectorAll('[data-person-id]').forEach((el) => el.onclick = () => selectPerson(tree.persons.find((p) => p.id === Number(el.dataset.personId))));
  for (const mode of ['graph','list']) document.querySelector('#' + mode + '-view').onclick = () => {
    state.treeView = state.controls?.getView?.();
    state.viewMode = mode;
    drawTreeView();
    document.querySelector('#' + mode + '-view').focus();
  };
  document.querySelector('#fit-tree').onclick = () => state.controls?.fit();
  document.querySelector('#zoom-in').onclick = () => state.controls?.zoomIn();
  document.querySelector('#zoom-out').onclick = () => state.controls?.zoomOut();
  drawTreeView();
}

function drawTreeView() {
  state.controls?.dispose?.();
  state.controls = null;
  const viewport = document.querySelector('#tree-viewport');
  const people = state.tree.persons.filter((p) => p.full_name.toLowerCase().includes(state.filter.trim().toLowerCase()));
  document.querySelector('#search-count').textContent = state.filter ? 'Найдено ' + people.length : '';
  document.querySelector('#selection-slot').replaceChildren();
  document.querySelector('#graph-view').setAttribute('aria-pressed', String(state.viewMode === 'graph'));
  document.querySelector('#list-view').setAttribute('aria-pressed', String(state.viewMode === 'list'));
  document.querySelector('.zoom-controls').hidden = state.viewMode !== 'graph';
  viewport.classList.toggle('is-list', state.viewMode === 'list');
  if (!people.length) {
    viewport.innerHTML = `<div class="empty-state"><div><span class="empty-symbol" aria-hidden="true">♧</span><h2>${state.filter ? 'Никого не нашли' : 'Начните вашу семейную историю'}</h2><p>${state.filter ? 'Проверьте имя или очистите поиск.' : 'Добавьте себя или самого старшего родственника. Достаточно имени.'}</p><button id="empty-action" class="btn btn--primary">${state.filter ? 'Очистить поиск' : 'Добавить первого человека'}</button></div></div>`;
    document.querySelector('#empty-action').onclick = () => {
      if (!state.filter) return personModal();
      state.filter = '';
      document.querySelector('#person-search').value = '';
      drawTreeView();
      document.querySelector('#person-search').focus();
    };
  } else if (state.viewMode === 'list') {
    viewport.innerHTML = `<div class="person-directory">${people.map((p) => `<a class="directory-card" href="/person/${p.id}" data-link><span class="mini-avatar">${escapeHtml(initials(p))}</span><div><strong>${escapeHtml(p.full_name)}</strong><span>${escapeHtml(lifeYears(p))}</span><small>${escapeHtml(p.occupation || 'Открыть историю человека')}</small></div><span aria-hidden="true">↗</span></a>`).join('')}</div>`;
  } else {
    state.controls = mountTree(viewport, state.tree, {
      filter:state.filter, selectedId:state.selected?.id, view:state.treeView,
      onSelect:selectPerson, onZoom:(value) => { document.querySelector('#zoom-value').textContent = value + '%'; }
    });
  }
  if (state.selected && state.viewMode === 'graph') renderSelection();
}

function personListItem(person) {
  return `<button class="person-list-item${state.selected?.id === person.id ? ' is-active' : ''}" data-person-id="${person.id}"><span class="mini-avatar" style="--person-color:${person.accent_color}">${escapeHtml(initials(person))}</span><span><strong>${escapeHtml(person.full_name)}</strong><small>${lifeYears(person)}</small></span></button>`;
}

function selectPerson(person) {
  if (state.filter && !person.full_name.toLowerCase().includes(state.filter.trim().toLowerCase())) {
    state.filter = '';
    state.treeView = null;
    document.querySelector('#person-search').value = '';
    drawTreeView();
  }
  state.selected = person;
  state.controls?.select(person.id);
  document.querySelectorAll('[data-person-id]').forEach((el) => el.classList.toggle('is-active', Number(el.dataset.personId) === person.id));
  if (state.viewMode === 'list') return navigate('/person/' + person.id);
  renderSelection();
}
function renderSelection() {
  const slot = document.querySelector('#selection-slot'); const p = state.selected;
  slot.innerHTML = `<aside class="selection-panel"><button class="icon-btn selection-panel__close" aria-label="Закрыть">×</button><span class="mini-avatar" style="--person-color:${p.accent_color}">${escapeHtml(initials(p))}</span><h3>${escapeHtml(p.full_name)}</h3><p>${lifeYears(p)}${p.occupation ? ` · ${escapeHtml(p.occupation)}` : ''}</p><div class="selection-panel__actions"><a class="btn btn--primary btn--small" href="/person/${p.id}" data-link>Открыть профиль</a><button class="btn btn--soft btn--small" id="quick-edit">Изменить</button></div></aside>`;
  slot.querySelector('.selection-panel__close').addEventListener('click', () => { state.selected = null; state.controls?.select(null); slot.replaceChildren(); document.querySelector('[data-node-id="' + p.id + '"]')?.focus(); });
  slot.querySelector('#quick-edit').addEventListener('click', () => personModal(p));
}

let previousFocus = null;
function openModal(content) {
  previousFocus = document.activeElement;
  modalContent.innerHTML = content;
  const heading = modal.querySelector('h2');
  if (heading) { heading.id = 'dialog-title'; modal.setAttribute('aria-labelledby', heading.id); }
  modal.showModal();
  modal.querySelector('input:not([type="color"]):not([type="file"]), textarea, select')?.focus();
}
modal.addEventListener('close', () => {
  if (previousFocus?.isConnected) previousFocus.focus();
});

function personModal(person = null, afterSave = null) {
  const edit = Boolean(person);
  openModal(`<form class="modal__body" id="person-form"><div class="modal__head"><div><h2>${edit ? 'Изменить персону' : 'Новая персона'}</h2><p>${edit ? 'Обновите сведения, которые известны семье.' : 'Начните с имени. Остальное можно дополнить позже.'}</p></div><button type="button" class="icon-btn" data-close>×</button></div>
    <div class="form-grid">
      ${field('first_name','Имя',person?.first_name,'text',true)}${field('last_name','Фамилия',person?.last_name)}
      ${field('middle_name','Отчество',person?.middle_name)}
      <div class="field"><label for="gender">Пол</label><select id="gender" name="gender"><option value="unknown">Не указан</option><option value="female" ${person?.gender === 'female' ? 'selected' : ''}>Женский</option><option value="male" ${person?.gender === 'male' ? 'selected' : ''}>Мужской</option><option value="other" ${person?.gender === 'other' ? 'selected' : ''}>Другой</option></select></div>
      ${field('birth_date','Дата рождения',person?.birth_date,'text',false,'ГГГГ-ММ-ДД')}${field('birth_place','Место рождения',person?.birth_place)}
      <div class="field"><label for="life_status">Статус</label><select id="life_status" name="life_status"><option value="unknown">Не указан</option><option value="alive" ${person?.life_status === 'alive' ? 'selected' : ''}>Жив(а)</option><option value="deceased" ${person?.life_status === 'deceased' ? 'selected' : ''}>Умер(ла)</option></select></div>
      ${field('death_date','Дата смерти',person?.death_date,'text',false,'ГГГГ-ММ-ДД')}
      ${field('occupation','Занятие или профессия',person?.occupation,'text',false,'Например, учитель')}
      <div class="field"><label for="accent_color">Цвет карточки</label><input id="accent_color" name="accent_color" type="color" value="${person?.accent_color || '#0f5a47'}"></div>
      ${field('birth_date_text','Уточнение даты рождения',person?.birth_date_text,'text',false,'Например, весна 1941 года')}${field('death_date_text','Уточнение даты смерти',person?.death_date_text)}${field('death_place','Место смерти',person?.death_place)}<div class="field field--full"><label for="biography">Краткая биография</label><textarea id="biography" name="biography" placeholder="Что особенно важно сохранить?">${escapeHtml(person?.biography || '')}</textarea></div>
    </div><div id="form-error"></div><div class="form-actions"><button type="button" class="btn btn--soft" data-close>Отмена</button><button class="btn btn--primary" type="submit">${edit ? 'Сохранить' : 'Добавить в древо'}</button></div></form>`);
  document.querySelector('#person-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const button = event.submitter; button.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));
      const saved = edit ? await api.updatePerson(person.id, data) : await api.createPerson(data);
      modal.close(); state.tree = null;
      state.treeView = state.controls?.getView?.();
      if (afterSave) await afterSave(await api.person(saved.id));
      else { await loadTree(true); state.selected = saved; renderTreePage(); }
      toast(edit ? 'Изменения сохранены' : 'Персона добавлена в древо');
    } catch (error) { formError(error); button.disabled = false; }
  });
}

function relationshipModal() {
  if (state.tree.persons.length < 2) return toast('Для связи нужны как минимум две персоны', true);
  const options = state.tree.persons.map((p) => `<option value="${p.id}">${escapeHtml(p.full_name)}</option>`).join('');
  openModal(`<form class="modal__body" id="relationship-form"><div class="modal__head"><div><h2>Новая родственная связь</h2><p>Для связи «родитель» сначала выберите родителя, затем ребёнка.</p></div><button type="button" class="icon-btn" data-close>×</button></div><div class="form-grid">
    <div class="field"><label for="person_from_id">Первая персона</label><select id="person_from_id" name="person_from_id">${options}</select></div>
    <div class="field"><label for="person_to_id">Вторая персона</label><select id="person_to_id" name="person_to_id">${options}</select></div>
    <div class="field field--full"><label for="type">Тип связи</label><select id="type" name="type"><option value="parent">Родитель → ребёнок</option><option value="spouse">Супруги</option><option value="sibling">Брат / сестра</option></select></div>
    <div class="field field--full"><label for="note">Примечание</label><input id="note" name="note" placeholder="Необязательно"></div></div><div id="form-error"></div><div class="form-actions"><button type="button" class="btn btn--soft" data-close>Отмена</button><button class="btn btn--primary" type="submit">Создать связь</button></div></form>`);
  const from = document.querySelector('#person_from_id'); const to = document.querySelector('#person_to_id');
  if (state.selected) {
    from.value = state.selected.id;
    to.value = state.tree.persons.find((p) => p.id !== state.selected.id)?.id;
  } else {
    to.selectedIndex = 1;
  }
  document.querySelector('#relationship-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const button = event.submitter; button.disabled = true;
    try { await api.createRelationship(Object.fromEntries(new FormData(event.currentTarget))); modal.close(); await loadTree(true); renderTreePage(); toast('Родственная связь создана'); }
    catch (error) { formError(error); button.disabled = false; }
  });
}

function field(name, label, value = '', type = 'text', required = false, placeholder = '') {
  return `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${escapeHtml(value || '')}" ${required ? 'required' : ''} placeholder="${placeholder}"></div>`;
}
function formError(error) {
  const el = document.querySelector('#form-error');
  if (!el) return toast(error.message, true);
  el.innerHTML = `<div class="form-error" role="alert" tabindex="-1">${escapeHtml(error.message)}</div>`;
  el.firstElementChild.focus();
}

async function personPage(id) {
  document.title = 'Персона — Древо'; showLoading();
  try { const person = await api.person(id); if (location.pathname === '/person/' + id) renderPersonPage(person); }
  catch (error) { if (error.code === 'UNAUTHORIZED') { state.user = null; state.sessionChecked = true; navigate('/signin'); } else showError(error); }
}

const relationshipLabels = { parent: 'родственная связь', spouse: 'супруг(а)', sibling: 'брат / сестра' };
function relativeLabel(rel, personId) {
  if (rel.type === 'spouse') return 'супруг(а)';
  if (rel.type === 'sibling') return 'брат / сестра';
  return rel.person_from_id === personId ? 'ребёнок' : 'родитель';
}

function renderPersonPage(person) {
  document.title = `${person.full_name} — Древо`;
  app.innerHTML = `<div class="shell">${header()}<main class="person-page" id="main-content"><a class="person-page__back" href="/tree" data-link>← Вернуться к древу</a>
    <section class="person-hero"><div class="person-hero__avatar">${initials(person)}</div><div><p>${lifeYears(person)}</p><h1>${escapeHtml(person.full_name)}</h1><p>${escapeHtml(person.occupation || 'Сведения о занятии не добавлены')}</p></div><div class="person-hero__actions"><button class="btn btn--gold" id="edit-person">Изменить</button><button class="btn btn--ghost" id="delete-person">Удалить</button></div></section>
    <div class="person-grid"><section class="panel"><h2>Жизненный путь</h2><dl class="details-list">
      ${detail('Дата рождения', fullDate(person.birth_date, person.birth_date_text))}${detail('Место рождения', person.birth_place || 'Не указано')}
      ${detail('Дата смерти', person.life_status === 'deceased' ? fullDate(person.death_date, person.death_date_text) : '—')}${detail('Место смерти', person.death_place || '—')}
      ${detail('Профессия', person.occupation || 'Не указана')}${detail('Статус', person.life_status === 'alive' ? 'Жив(а)' : person.life_status === 'deceased' ? 'Умер(ла)' : 'Не указан')}
    </dl><div class="biography"><h3>Биография</h3><p>${escapeHtml(person.biography || 'Биография пока не добавлена. Запишите семейные воспоминания, характер, интересы и важные факты.')}</p></div></section>
    <aside class="panel"><h2>Родственники</h2><div class="relative-list">${person.relationships.length ? person.relationships.map((r) => `<a class="relative-card" href="/person/${r.relative_id}" data-link><span class="mini-avatar">${escapeHtml(r.relative_name.split(' ').map((s) => s[0]).slice(0,2).join(''))}</span><span class="relative-card__copy"><strong>${escapeHtml(r.relative_name)}</strong><small>${relativeLabel(r, person.id)}</small></span></a><button class="text-button relation-remove" data-remove-relation="${r.id}" aria-label="Удалить связь с ${escapeHtml(r.relative_name)}">Убрать связь</button>`).join('') : '<p style="color:var(--muted);font-size:.8rem">Связи пока не добавлены.</p>'}</div>
    <h3>Хронология</h3><div class="timeline">${person.events.length ? person.events.map(eventTemplate).join('') : '<p style="color:var(--muted);font-size:.8rem">Событий пока нет.</p>'}</div><button class="btn btn--soft btn--small" id="add-event">＋ Добавить событие</button></aside>
    <section class="panel media-panel"><div class="media-panel__head"><div><span class="eyebrow">Семейные материалы</span><h2>Фото, голоса и документы</h2><p>Файлы хранятся в защищённой базе рядом с историей этой персоны.</p></div><button class="btn btn--primary" id="add-media">＋ Загрузить медиа</button></div>
      <div class="media-gallery">${person.media?.length ? person.media.map(mediaTemplate).join('') : '<div class="media-empty"><div class="media-empty__icon">✦</div><strong>Здесь появятся семейные материалы</strong><span>Добавьте фотографию, аудиозапись, видео или PDF до 25 МБ.</span></div>'}</div>
    </section></div></main></div>`;
  document.querySelectorAll('[data-remove-relation]').forEach((button) => button.onclick = async () => {
    if (!confirm('Удалить эту связь? Карточки людей сохранятся.')) return;
    try { await api.deleteRelationship(button.dataset.removeRelation); state.tree = null; renderPersonPage(await api.person(person.id)); toast('Связь удалена'); } catch (error) { toast(error.message, true); }
  });
  document.querySelector('#edit-person').addEventListener('click', () => personEditFromProfile(person));
  document.querySelector('#delete-person').addEventListener('click', () => deletePerson(person));
  document.querySelector('#add-event').addEventListener('click', () => eventModal(person));
  document.querySelector('#add-media').addEventListener('click', () => mediaModal(person));
  document.querySelectorAll('[data-edit-event]').forEach((el) => el.addEventListener('click', () => eventModal(person, person.events.find((e) => e.id === Number(el.dataset.editEvent)))));
  document.querySelectorAll('[data-delete-event]').forEach((el) => el.addEventListener('click', () => deleteEvent(person, Number(el.dataset.deleteEvent))));
  document.querySelectorAll('[data-delete-media]').forEach((el) => el.addEventListener('click', () => deleteMedia(person, Number(el.dataset.deleteMedia))));
}

function detail(label, value) { return `<div class="detail"><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`; }
function eventTemplate(event) { return `<article class="timeline-event"><time>${escapeHtml(fullDate(event.event_date, event.event_date_text))}</time><h3>${escapeHtml(event.title)}</h3><p>${escapeHtml([event.place, event.description].filter(Boolean).join(' · ') || 'Без описания')}</p><div class="timeline-event__tools"><button class="btn btn--soft btn--small" data-edit-event="${event.id}">Изменить</button><button class="btn btn--danger btn--small" data-delete-event="${event.id}">Удалить</button></div></article>`; }

function mediaSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / 1024 ** 2).toFixed(1)} МБ`;
}

function mediaTemplate(media) {
  const url = `/api/media/${media.id}`;
  let preview = `<a class="media-document" href="${url}" target="_blank" rel="noopener"><span>PDF</span><strong>${escapeHtml(media.filename)}</strong></a>`;
  if (media.mime_type.startsWith('image/')) preview = `<img src="${url}" alt="${escapeHtml(media.caption || media.filename)}" loading="lazy">`;
  if (media.mime_type.startsWith('audio/')) preview = `<div class="media-audio"><span>Звук семейной истории</span><audio src="${url}" controls preload="metadata"></audio></div>`;
  if (media.mime_type.startsWith('video/')) preview = `<video src="${url}" controls preload="metadata"></video>`;
  const saved = media.compression === 'brotli' ? ` · сжато до ${mediaSize(media.stored_size)}` : '';
  return `<article class="media-item"><div class="media-item__preview">${preview}</div><div class="media-item__copy"><strong>${escapeHtml(media.caption || media.filename)}</strong><span>${mediaSize(media.original_size)}${saved}</span><a href="${url}" target="_blank" rel="noopener" aria-label="Открыть файл ${escapeHtml(media.filename)}">Открыть файл ↗</a></div><button class="media-delete" data-delete-media="${media.id}" aria-label="Удалить ${escapeHtml(media.filename)}">×</button></article>`;
}

function personEditFromProfile(person) {
  personModal(person, (saved) => renderPersonPage(saved));
}

async function deletePerson(person) {
  if (!confirm(`Удалить ${person.full_name}? Связи и события этой персоны тоже будут удалены.`)) return;
  try { await api.deletePerson(person.id); state.tree = null; toast('Персона удалена'); navigate('/tree'); }
  catch (error) { toast(error.message, true); }
}

function eventModal(person, event = null) {
  openModal(`<form class="modal__body" id="event-form"><div class="modal__head"><div><h2>${event ? 'Изменить событие' : 'Новое событие'}</h2><p>Хронология ${escapeHtml(person.full_name)}</p></div><button type="button" class="icon-btn" data-close>×</button></div><div class="form-grid">
    ${field('title','Название события',event?.title,'text',true,'Например, переезд')}${field('event_date','Дата',event?.event_date,'text',false,'ГГГГ или ГГГГ-ММ-ДД')}
    ${field('event_date_text','Уточнение даты',event?.event_date_text,'text',false,'Например, весной 1985 года')}${field('place','Место',event?.place)}
    <div class="field field--full"><label for="description">Описание</label><textarea id="description" name="description">${escapeHtml(event?.description || '')}</textarea></div></div><div id="form-error"></div><div class="form-actions"><button type="button" class="btn btn--soft" data-close>Отмена</button><button class="btn btn--primary" type="submit">Сохранить событие</button></div></form>`);
  document.querySelector('#event-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const button = e.submitter; button.disabled = true;
    try { const data = Object.fromEntries(new FormData(e.currentTarget)); if (event) await api.updateEvent(event.id, data); else await api.createEvent(person.id, data); modal.close(); renderPersonPage(await api.person(person.id)); toast('Событие сохранено'); }
    catch (error) { formError(error); button.disabled = false; }
  });
}

async function deleteEvent(person, id) {
  if (!confirm('Удалить это событие из хронологии?')) return;
  try { await api.deleteEvent(id); renderPersonPage(await api.person(person.id)); toast('Событие удалено'); }
  catch (error) { toast(error.message, true); }
}

function mediaModal(person) {
  openModal(`<form class="modal__body" id="media-form"><div class="modal__head"><div><h2>Добавить семейный материал</h2><p>Файл будет сохранён в базе данных и доступен только владельцу древа.</p></div><button type="button" class="icon-btn" data-close>×</button></div>
    <label class="upload-drop" for="media-file"><input id="media-file" name="file" type="file" required accept="image/*,audio/*,video/*,application/pdf"><span class="upload-drop__icon">↥</span><strong>Выберите файл</strong><small>Фото, аудио, видео или PDF · до 25 МБ</small><em id="chosen-file">Файл не выбран</em></label>
    <div class="field"><label for="media-caption">Подпись</label><input id="media-caption" name="caption" maxlength="500" placeholder="Например, семейный праздник, 1987 год"></div>
    <div id="form-error"></div><div class="form-actions"><button type="button" class="btn btn--soft" data-close>Отмена</button><button class="btn btn--primary" type="submit">Загрузить в архив</button></div></form>`);
  const input = document.querySelector('#media-file');
  input.addEventListener('change', () => { const file = input.files[0]; document.querySelector('#chosen-file').textContent = file ? `${file.name} · ${mediaSize(file.size)}` : 'Файл не выбран'; });
  document.querySelector('#media-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const button = event.submitter; const file = input.files[0];
    if (!file) return formError(new Error('Выберите файл'));
    if (file.size > 25 * 1024 * 1024) return formError(new Error('Размер файла превышает 25 МБ'));
    button.disabled = true; button.textContent = 'Сохраняем…';
    try {
      await api.uploadMedia(person.id, file, document.querySelector('#media-caption').value);
      modal.close(); renderPersonPage(await api.person(person.id)); toast('Материал добавлен в семейный архив');
    } catch (error) { formError(error); button.disabled = false; button.textContent = 'Загрузить в архив'; }
  });
}

async function deleteMedia(person, id) {
  if (!confirm('Удалить этот материал из семейного архива?')) return;
  try { await api.deleteMedia(id); renderPersonPage(await api.person(person.id)); toast('Материал удалён'); }
  catch (error) { toast(error.message, true); }
}

async function route() {
  state.cleanupVisual?.(); state.cleanupVisual = null;
  state.treeView = state.controls?.getView?.() || state.treeView;
  state.controls?.dispose?.(); state.controls = null;
  if (modal.open) modal.close();
  const path = location.pathname;
  const href = location.href;
  if (!location.hash) window.scrollTo({ top: 0, behavior: 'instant' });
  await ensureSession();
  if (href !== location.href) return;
  if (path === '/') {
    await homePage();
    return;
  }
  if (path === '/signin' || path === '/signup') {
    if (state.user) return navigate('/', true);
    return authPage(path.slice(1));
  }
  if (path === '/print') return state.user ? printPage() : navigate(registrationRequired, true);
  if (path === '/tree') return state.user ? treePage() : navigate(registrationRequired, true);
  const person = path.match(/^\/person\/(\d+)$/);
  if (person) return state.user ? personPage(Number(person[1])) : navigate(registrationRequired, true);
  showError(new Error('Страница не найдена'));
}

document.addEventListener('click', (event) => {
  const logout = event.target.closest('[data-logout]');
  if (logout) {
    event.preventDefault();
    api.logout().then(() => { state.user = null; state.sessionChecked = true; state.tree = null; state.selected = null; toast('Вы вышли из аккаунта'); state.filter = ''; state.treeView = null; navigate('/'); }).catch((error) => toast(error.message, true));
    return;
  }
  const link = event.target.closest('a[data-link]');
  if (!link || link.origin !== location.origin || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
  event.preventDefault(); navigate(link.pathname + link.search + link.hash);
  if (event.detail === 0) requestAnimationFrame(() => { const heading = app.querySelector('h1'); if (heading) { heading.tabIndex = -1; heading.focus(); } });
});
modal.addEventListener('click', (event) => {
  if (event.target === modal || event.target.closest('[data-close]')) modal.close();
});
window.addEventListener('popstate', () => route().catch(showError));
route().catch(showError);
