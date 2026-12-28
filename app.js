/* Noche a Noche · PWA local-first */
(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const root = $('#modal-root');
  const toastRoot = $('#toast-root');
  const nowYear = new Date().getFullYear();
  const DEFAULT_SETTINGS = { currency: '€', custom: { cocktail: [], shot: [] } };
  const CATEGORIES = {
    beer: { label: 'Cerveza', emoji: '🍺', short: 'Cervezas' },
    cocktail: { label: 'Cubata', emoji: '🍹', short: 'Cubatas' },
    shot: { label: 'Chupito', emoji: '🥃', short: 'Chupitos' },
    joint: { label: 'Porro', emoji: '🌿', short: 'Porros' },
    hookah: { label: 'Cachimba', emoji: '💨', short: 'Cachimbas' }
  };
  const DEFAULT_CHOICES = {
    cocktail: ['Roncola', 'Whiskey Cola', 'Vodka Redbull', 'Vodka Naranja', 'Vodka Limón', 'Ginebra Limón'],
    shot: ['Tequila', 'Tekifresi', 'Plata o plomo', 'Chupito txosna especial', 'Jäger']
  };
  const state = {
    events: [], settings: structuredCloneSafe(DEFAULT_SETTINGS), tab: 'home',
    historyYear: 'all', historyType: 'all', search: '',
    statsYear: String(nowYear), statsType: 'all', timer: null, toastTimer: null,
    modalPhotoDraft: null, modalPhotoEventId: null, undoToken: 0
  };

  function structuredCloneSafe(value) { return JSON.parse(JSON.stringify(value)); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  function id() { return (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`); }
  function localInputValue(date = new Date()) {
    const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  }
  function toISO(localValue) {
    if (!localValue) return null;
    const date = new Date(localValue);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  function validDate(value) { const date = new Date(value); return value && !Number.isNaN(date.getTime()) ? date : null; }
  function fmtDate(value, options = {}) {
    const date = validDate(value);
    if (!date) return 'Sin fecha';
    return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', ...options }).format(date);
  }
  function fmtTime(value) {
    const date = validDate(value);
    return date ? new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' }).format(date) : '—';
  }
  function dateInput(value) { const date = validDate(value); return date ? localInputValue(date) : ''; }
  function durationMs(event) {
    const start = validDate(event.startAt);
    if (!start) return 0;
    const end = validDate(event.closed ? event.endAt : new Date());
    return Math.max(0, (end || new Date()).getTime() - start.getTime());
  }
  function durationText(ms) {
    const minutes = Math.floor(ms / 60000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;
    return days ? `${days} d ${hours} h` : hours ? `${hours} h ${mins} min` : `${mins} min`;
  }
  function eventItems(event) { return Array.isArray(event.items) ? event.items : []; }
  function count(event, category, kind = null) {
    return eventItems(event).filter(item => item.category === category && (kind == null || item.kind === kind)).length;
  }
  function eventTotal(event) { return eventItems(event).length; }
  function activeEvent() { return state.events.find(event => !event.closed) || null; }
  function yearOf(event) { const d = validDate(event.startAt); return d ? String(d.getFullYear()) : '—'; }
  function currency(value) { return `${Number(value || 0).toLocaleString('es-ES', { maximumFractionDigits: 2 })} ${esc(state.settings.currency || '€')}`; }
  function summary(event) {
    return Object.keys(CATEGORIES).map(category => {
      const amount = count(event, category);
      return amount ? `${CATEGORIES[category].emoji} ${amount}` : '';
    }).filter(Boolean).join(' · ') || 'Sin consumiciones';
  }
  function sortEvents(events) { return [...events].sort((a, b) => new Date(b.startAt || 0) - new Date(a.startAt || 0)); }
  function toast(message, undo) {
    clearTimeout(state.toastTimer);
    window.__lastUndo = undo || null;
    const token = ++state.undoToken;
    toastRoot.innerHTML = `<div class="toast ${undo ? '' : 'plain'}"><span>${esc(message)}</span>${undo ? '<button type="button" data-action="undo">Deshacer</button>' : ''}</div>`;
    if (undo) state.undoToken = token;
    state.toastTimer = setTimeout(() => { if (state.undoToken === token) toastRoot.innerHTML = ''; }, undo ? 4000 : 2600);
  }
  function setModal(content, extraClass = '') {
    root.innerHTML = `<div class="modal-backdrop ${extraClass}" data-action="backdrop-close"><section class="sheet" role="dialog" aria-modal="true">${content}</section></div>`;
  }
  function closeModal() {
    root.innerHTML = '';
    state.modalPhotoDraft = null;
    state.modalPhotoEventId = null;
  }
  function field(label, control, full = false) {
    return `<label class="field ${full ? 'full' : ''}"><span class="field-label">${label}</span>${control}</label>`;
  }
  function input(name, label, value = '', type = 'text', attrs = '') {
    return field(label, `<input class="control" name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`);
  }
  function selectOptions(items, selected) {
    return items.map(item => `<option value="${esc(item.value)}" ${item.value === selected ? 'selected' : ''}>${esc(item.label)}</option>`).join('');
  }

  async function saveEvent(event, rerender = true) {
    event.updatedAt = new Date().toISOString();
    await NocheDB.saveEvent(event);
    const index = state.events.findIndex(item => item.id === event.id);
    if (index < 0) state.events.push(event); else state.events[index] = event;
    if (rerender) renderCurrent();
  }
  async function reload() {
    state.events = sortEvents(await NocheDB.getAllEvents());
    state.settings = { ...structuredCloneSafe(DEFAULT_SETTINGS), ...(await NocheDB.getSettings() || {}) };
    state.settings.custom = { ...DEFAULT_SETTINGS.custom, ...(state.settings.custom || {}) };
    renderCurrent();
  }
  function switchTab(tab) {
    state.tab = tab;
    $$('.tab').forEach(button => button.classList.toggle('active', button.dataset.tab === tab));
    $$('.screen').forEach(screen => { screen.hidden = screen.id !== `screen-${tab === 'home' ? 'home' : tab}`; });
    renderCurrent();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function renderCurrent() {
    if (state.tab === 'home') renderHome();
    if (state.tab === 'history') renderHistory();
    if (state.tab === 'stats') renderStats();
    if (state.tab === 'settings') renderSettings();
  }

  function renderHome() {
    const host = $('#home-view');
    const active = activeEvent();
    const thisYear = state.events.filter(event => yearOf(event) === String(nowYear));
    const parties = thisYear.filter(event => event.type === 'party').length;
    const outings = thisYear.filter(event => event.type === 'outing').length;
    if (!active) {
      clearInterval(state.timer);
      host.innerHTML = `<div class="page-heading"><div><p class="eyebrow">Tu año, a tu ritmo</p><h1 id="home-title">Buenas noches.</h1></div><span class="subtle small">${nowYear}</span></div>
        <div class="year-strip"><div class="year-icon">✦</div><div><strong>Tu ${nowYear} en una mirada</strong><span>${parties} fiestas · ${outings} salidas registradas</span></div></div>
        <div class="empty-state"><div class="empty-art">🌙</div><h2>¿Plan para esta noche?</h2><p>Empieza un evento y registra cada momento con un toque. Tus datos se quedan en este dispositivo.</p><button class="primary-button" data-action="new-event">＋ Iniciar una noche</button></div>`;
      return;
    }
    clearInterval(state.timer);
    host.innerHTML = `<div class="page-heading"><div><p class="eyebrow">${active.type === 'party' ? 'Fiesta en curso' : 'Salida en curso'}</p><h1 id="home-title">La noche.</h1></div><button class="icon-button" data-action="edit-active" aria-label="Editar evento">✎</button></div>
      <article class="hero-card"><div class="hero-top"><div><span class="live-label">En curso</span><h2 class="hero-title">${esc(active.title || 'Noche sin título')}</h2><div class="hero-meta">${esc(active.place || (active.type === 'party' ? 'Fiesta' : 'Salida'))} · ${fmtDate(active.startAt, { weekday: 'short' })} · ${fmtTime(active.startAt)}</div></div><div class="duration-box"><strong id="event-duration-head">${durationText(durationMs(active))}</strong><span>de noche</span></div></div>
        <div class="total-row"><span>Consumos de esta noche</span><div class="total-number" id="event-total">${eventTotal(active)} <small>total</small></div></div>
        <div class="drink-grid">
          ${drinkButton('beer', active, 'add-beer', 'primary-drink')}
          ${drinkButton('cocktail', active, 'choose-cocktail', '')}
          ${drinkButton('shot', active, 'choose-shot', '')}
          ${drinkButton('joint', active, 'add-joint', '')}
          ${drinkButton('hookah', active, 'add-hookah', 'wide')}
        </div></article>
      <div class="section"><div class="section-title"><h2>Lo de esta noche</h2><span class="subtle small">${eventTotal(active)} en total</span></div><div id="active-consumption-list">${renderConsumptionList(active, true)}</div></div>
      <div class="section"><div class="section-title"><h2>Detalles</h2><span class="subtle small">Se guarda automáticamente</span></div>
        <div class="quick-fields card card-pad">
          <label class="field"><span class="field-label">Gasto aproximado</span><div class="money-input"><input class="control" type="number" min="0" step="0.5" inputmode="decimal" data-action="active-spend" value="${esc(active.spend || '')}" placeholder="0"><span class="currency">${esc(state.settings.currency)}</span></div></label>
          <label class="field"><span class="field-label">Lugar / zona</span><input class="control" data-action="active-place" value="${esc(active.place || '')}" placeholder="Ej. Casco Viejo"></label>
          <label class="field full"><span class="field-label">Notas de la noche</span><textarea class="textarea-control" data-action="active-notes" placeholder="Guarda aquí lo que quieras recordar…">${esc(active.notes || '')}</textarea></label>
          <div class="field full"><span class="field-label">Fotos · ${Array.isArray(active.photos) ? active.photos.length : 0}/5</span>${renderPhotos(active.photos || [], 'active', active.id)}</div>
        </div>
      </div>
      <button class="danger-button full close-button" data-action="close-event">Cerrar ${active.type === 'party' ? 'fiesta' : 'salida'} ✦</button>`;
    updateDuration();
    state.timer = setInterval(updateDuration, 15000);
  }
  function drinkButton(category, event, action, extra) {
    const config = CATEGORIES[category];
    const amount = count(event, category);
    return `<button class="drink-button ${extra}" data-action="${action}" aria-label="Añadir ${config.label}"><span class="drink-top"><span class="drink-emoji">${config.emoji}</span><span class="drink-count">${amount}</span></span><span class="drink-label">${config.label}${category === 'cocktail' || category === 'shot' ? ' ＋' : ' ＋1'}</span></button>`;
  }
  function updateDuration() {
    const event = activeEvent();
    if (!event) return;
    const duration = durationText(durationMs(event));
    const head = $('#event-duration-head');
    if (head) head.textContent = duration;
  }
  function renderConsumptionList(event, editable) {
    const items = [...eventItems(event)].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    if (!items.length) return '<div class="empty-inline">Todavía no has añadido consumiciones. Un toque en los botones de arriba lo registra.</div>';
    return `<div class="consumption-list">${items.map(item => {
      const info = CATEGORIES[item.category] || { emoji: '•', label: item.category };
      const title = item.category === 'beer' || item.category === 'joint' || item.category === 'hookah' ? info.label : `${info.label} · ${item.kind || 'Otro'}`;
      const eventId = esc(event.id);
      return `<div class="consumption-row"><span class="consumption-icon">${info.emoji}</span><div><div class="consumption-title">${esc(title)}</div><div class="consumption-time">${fmtTime(item.timestamp)}${item.category === 'cocktail' || item.category === 'shot' ? ` · ${fmtDate(item.timestamp, { day: 'numeric', month: 'short' })}` : ''}</div></div>${editable ? `<div class="row-actions"><button class="icon-button" data-action="minus-kind" data-event="${eventId}" data-category="${esc(item.category)}" data-kind="${esc(item.kind || '')}" aria-label="Quitar uno">−</button><button class="icon-button" data-action="add-kind" data-event="${eventId}" data-category="${esc(item.category)}" data-kind="${esc(item.kind || '')}" aria-label="Añadir otro">＋</button><button class="icon-button danger" data-action="remove-item" data-event="${eventId}" data-item="${esc(item.id)}" aria-label="Borrar entrada">×</button></div>` : ''}</div>`;
    }).join('')}</div>`;
  }
  function renderPhotos(photos, target, eventId) {
    return `<div class="photo-strip">${photos.map((photo, index) => `<div class="photo-thumb"><img src="${esc(photo)}" alt="Foto de la noche ${index + 1}"><button type="button" data-action="remove-photo" data-target="${target}" data-event="${esc(eventId)}" data-index="${index}" aria-label="Quitar foto">×</button></div>`).join('')}${photos.length < 5 ? `<label class="photo-add" aria-label="Añadir foto"><span>＋</span><input type="file" accept="image/*" multiple data-photo-target="${target}" data-event="${esc(eventId)}"></label>` : ''}</div>`;
  }

  function openCreateEvent() {
    setModal(`<div class="sheet-handle"></div><header class="sheet-head"><div><p class="eyebrow">Arranca el recuerdo</p><h2>Nueva noche</h2><p>Podrás editar los detalles cuando quieras.</p></div><button class="sheet-close" data-action="close-modal" aria-label="Cerrar">×</button></header>
      <form id="create-event-form"><div class="field"><span class="field-label">¿Qué plan es?</span><div class="type-picker"><button type="button" class="type-option active" data-pick-type="party"><span>🎉</span><strong>Fiesta</strong></button><button type="button" class="type-option" data-pick-type="outing"><span>🍸</span><strong>Salida a tomar algo</strong></button></div><input type="hidden" name="type" value="party"></div>
      <div class="form-grid mt16">${input('title', 'Título', '', 'text', 'required maxlength="80" placeholder="Ej. Santo Tomás"')}${input('place', 'Lugar / zona (opcional)', '', 'text', 'maxlength="100" placeholder="Casco Viejo"')}${field('Fecha y hora de inicio', `<input class="control" name="startAt" type="datetime-local" value="${localInputValue()}" required>`, true)}</div>
      <div class="sheet-actions"><button class="secondary-button" type="button" data-action="close-modal">Ahora no</button><button class="primary-button" type="submit">Empezar noche ✦</button></div></form>`);
  }
  function openChoice(category, eventId) {
    const custom = state.settings.custom[category] || [];
    const choices = [...DEFAULT_CHOICES[category], ...custom.filter(item => !DEFAULT_CHOICES[category].includes(item))];
    const label = category === 'cocktail' ? 'Elige tu cubata' : 'Elige tu chupito';
    const emoji = CATEGORIES[category].emoji;
    const buttons = choices.map(value => `<button type="button" class="choice-button" data-choice="${esc(value)}" data-category="${category}" data-event="${esc(eventId || '')}"><span class="choice-emoji">${emoji}</span>${esc(value)}</button>`).join('');
    setModal(`<div class="sheet-handle"></div><header class="sheet-head"><div><p class="eyebrow">Un toque y queda apuntado</p><h2>${label}</h2><p>Se guardará la hora automáticamente.</p></div><button class="sheet-close" data-action="close-modal">×</button></header><div class="choice-grid">${buttons}<button type="button" class="choice-button" data-choice-other="true" data-category="${category}" data-event="${esc(eventId || '')}"><span class="choice-emoji">✎</span>Otro…</button></div>`);
  }
  function openOther(category, eventId) {
    const label = category === 'cocktail' ? 'Nombre del cubata' : 'Nombre del chupito';
    setModal(`<div class="sheet-handle"></div><header class="sheet-head"><div><p class="eyebrow">Personalizado</p><h2>¿Cuál era?</h2><p>Si quieres, guárdalo para la próxima.</p></div><button class="sheet-close" data-action="close-modal">×</button></header><form id="other-consumption-form" data-category="${category}" data-event="${esc(eventId || '')}"><label><span class="field-label">${label}</span><input class="control" name="kind" maxlength="50" required autofocus placeholder="Escribe el nombre"></label><label class="favorite-toggle"><input type="checkbox" name="favorite" checked> Guardar en mi lista de opciones</label><div class="sheet-actions"><button class="secondary-button" type="button" data-action="back-to-choice" data-category="${category}" data-event="${esc(eventId || '')}">Volver</button><button class="primary-button" type="submit">Añadir ${CATEGORIES[category].label}</button></div></form>`);
  }
  async function addItem(event, category, kind, withUndo = true) {
    if (!event) return;
    const item = { id: id(), category, kind: kind || null, timestamp: new Date().toISOString() };
    event.items = [...eventItems(event), item];
    await saveEvent(event);
    if (withUndo) {
      const itemId = item.id;
      toast(`${CATEGORIES[category].label}${kind ? ` · ${kind}` : ''} añadido`, async () => {
        const latest = state.events.find(entry => entry.id === event.id);
        if (!latest) return;
        latest.items = eventItems(latest).filter(entry => entry.id !== itemId);
        await saveEvent(latest);
        toast('Consumo deshecho');
      });
    }
  }
  function getEventById(idValue) { return state.events.find(event => event.id === idValue) || null; }
  async function addByAction(category, kind) {
    const event = activeEvent();
    if (!event) { toast('Primero inicia una noche'); return; }
    await addItem(event, category, kind || null, true);
  }
  async function removeItem(event, itemId, undoable) {
    if (!event) return;
    const item = eventItems(event).find(entry => entry.id === itemId);
    if (!item) return;
    event.items = eventItems(event).filter(entry => entry.id !== itemId);
    await saveEvent(event);
    if (undoable) {
      toast('Consumo eliminado', async () => {
        const latest = getEventById(event.id);
        if (!latest) return;
        latest.items = [...eventItems(latest), item].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        await saveEvent(latest);
        toast('Consumo recuperado');
      });
    }
  }
  async function addChosen(category, kind, eventId) {
    const event = eventId ? getEventById(eventId) : activeEvent();
    closeModal();
    if (!event) return;
    await addItem(event, category, kind, !event.closed);
    if (event.closed) openDetail(event.id);
  }

  function renderHistory() {
    const host = $('#history-view');
    const savedEvents = state.events.filter(event => event.closed);
    const years = [...new Set(savedEvents.map(yearOf).filter(year => year !== '—'))].sort((a, b) => b - a);
    const selectedYear = state.historyYear;
    const events = sortEvents(savedEvents).filter(event => {
      const query = state.search.trim().toLocaleLowerCase('es');
      const matchesSearch = !query || [event.title, event.place, event.notes, event.finalNote].some(value => String(value || '').toLocaleLowerCase('es').includes(query));
      return matchesSearch && (selectedYear === 'all' || yearOf(event) === selectedYear) && (state.historyType === 'all' || event.type === state.historyType);
    });
    host.innerHTML = `<div class="page-heading"><div><p class="eyebrow">Todas tus noches</p><h1 id="history-title">Historial</h1></div><span class="subtle small">${events.length} ${events.length === 1 ? 'evento' : 'eventos'}</span></div>
      <div class="search-wrap"><input id="history-search" class="control" value="${esc(state.search)}" placeholder="Buscar por título, lugar o nota" autocomplete="off"></div>
      <div class="filter-row" role="group" aria-label="Filtrar por año"><button class="filter-chip ${selectedYear === 'all' ? 'active' : ''}" data-history-year="all">Todos</button>${years.map(year => `<button class="filter-chip ${selectedYear === year ? 'active' : ''}" data-history-year="${year}">${year}</button>`).join('')}</div>
      <div class="filter-row" role="group" aria-label="Filtrar por tipo"><button class="filter-chip ${state.historyType === 'all' ? 'active' : ''}" data-history-type="all">Todo</button><button class="filter-chip ${state.historyType === 'party' ? 'active' : ''}" data-history-type="party">Fiesta</button><button class="filter-chip ${state.historyType === 'outing' ? 'active' : ''}" data-history-type="outing">Salida</button></div>
      ${events.length ? `<div class="event-list">${events.map(eventCard).join('')}</div>` : `<div class="empty-state"><div class="empty-art">${savedEvents.length ? '⌕' : '📖'}</div><h2>${savedEvents.length ? 'No aparece nada' : 'Tu historia empieza aquí'}</h2><p>${savedEvents.length ? 'Prueba a cambiar los filtros o buscar otra palabra.' : 'Cuando cierres tu primera noche, podrás volver a ella desde aquí.'}</p>${savedEvents.length ? '<button class="secondary-button" data-action="clear-history-filters">Limpiar filtros</button>' : '<button class="primary-button" data-tab="home">Iniciar una noche</button>'}</div>`}`;
  }
  function eventCard(event) {
    const photo = event.photos && event.photos[0];
    const typeLabel = event.type === 'party' ? 'Fiesta' : 'Salida';
    return `<article class="event-card" data-action="open-detail" data-event="${esc(event.id)}"><div class="event-cover">${photo ? `<img src="${esc(photo)}" alt="">` : event.type === 'party' ? '🎉' : '🍸'}</div><div class="event-body"><div class="event-line"><span class="badge ${event.type === 'outing' ? 'salida' : ''}">${typeLabel}</span><span class="event-rating">${event.rating ? '★'.repeat(event.rating) : ''}</span></div><h3>${esc(event.title || 'Noche sin título')}</h3><div class="event-meta">${fmtDate(event.startAt)} · ${durationText(durationMs(event))}${event.place ? ` · ${esc(event.place)}` : ''}</div><div class="event-summary">${esc(summary(event))}</div></div></article>`;
  }

  function openDetail(eventId) {
    const event = getEventById(eventId);
    if (!event) return;
    state.modalPhotoEventId = event.id;
    state.modalPhotoDraft = [...(event.photos || [])];
    const typeOptions = [{ value: 'party', label: 'Fiesta' }, { value: 'outing', label: 'Salida a tomar algo' }];
    const rating = Number(event.rating || 0);
    const itemRows = [...eventItems(event)].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    const duration = durationText(durationMs(event));
    const alcoholTotal = count(event, 'beer') + count(event, 'cocktail') + count(event, 'shot');
    const start = fmtDate(event.startAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const end = event.closed ? `${fmtDate(event.endAt, { day: 'numeric', month: 'short' })} · ${fmtTime(event.endAt)}` : 'En curso';
    const photo = state.modalPhotoDraft[0];
    const photosHtml = renderPhotos(state.modalPhotoDraft, 'modal', event.id);
    const breakdown = Object.keys(CATEGORIES).map(category => {
      const entries = new Map();
      eventItems(event).filter(item => item.category === category).forEach(item => { const name = item.kind || CATEGORIES[category].label; entries.set(name, (entries.get(name) || 0) + 1); });
      return [...entries.entries()].map(([name, amount]) => `${CATEGORIES[category].emoji} ${esc(name)} × ${amount}`);
    }).flat();
    const timeline = itemRows.length ? `<div class="timeline">${itemRows.map(item => `<div class="timeline-row"><span class="timeline-time">${fmtTime(item.timestamp)}</span><i class="timeline-dot"></i><span class="timeline-text">${esc(CATEGORIES[item.category]?.emoji || '')} ${esc(CATEGORIES[item.category]?.label || item.category)}${item.kind ? ` · ${esc(item.kind)}` : ''}</span><span class="row-actions"><button type="button" class="timeline-remove" data-action="edit-detail-item" data-event="${esc(event.id)}" data-item="${esc(item.id)}" aria-label="Editar consumo">✎</button><button type="button" class="timeline-remove" data-action="remove-detail-item" data-event="${esc(event.id)}" data-item="${esc(item.id)}" aria-label="Eliminar consumo">×</button></span></div>`).join('')}</div>` : '<div class="empty-inline">No hay consumiciones registradas.</div>';
    setModal(`<div class="sheet-handle"></div><header class="sheet-head"><div><p class="eyebrow">${event.closed ? 'Noche guardada' : 'Evento en curso'}</p><h2>Detalle y edición</h2><p>${esc(event.title || 'Noche sin título')}</p></div><button class="sheet-close" data-action="close-modal">×</button></header>
      ${photo ? `<img class="detail-photo" src="${esc(photo)}" alt="Foto del evento">` : '<div class="detail-photo-placeholder">🌙</div>'}
      <form id="edit-event-form" data-event="${esc(event.id)}"><div class="form-grid">
        ${input('title', 'Título', event.title || '', 'text', 'required maxlength="80"')}
        ${field('Tipo', `<select class="select-control" name="type">${selectOptions(typeOptions, event.type || 'party')}</select>`)}
        ${input('place', 'Lugar / zona', event.place || '', 'text', 'maxlength="100"')}
        ${field('Estado', `<select class="select-control" name="closed"><option value="false" ${event.closed ? '' : 'selected'}>En curso</option><option value="true" ${event.closed ? 'selected' : ''}>Cerrado</option></select>`)}
        ${field('Inicio', `<input class="control" type="datetime-local" name="startAt" value="${dateInput(event.startAt)}" required>`)}
        ${field('Fin', `<input class="control" type="datetime-local" name="endAt" value="${dateInput(event.endAt)}" ${event.closed ? 'required' : ''}>`)}
        ${field(`Gasto (${esc(state.settings.currency)})`, `<input class="control" type="number" name="spend" min="0" step="0.5" inputmode="decimal" value="${esc(event.spend || '')}">`)}
        ${field('Valoración', `<div class="stars">${[1,2,3,4,5].map(value => `<button type="button" class="star-button ${value <= rating ? 'active' : ''}" data-rate="${value}" aria-label="${value} estrellas">★</button>`).join('')}</div><input type="hidden" name="rating" value="${rating}">`)}
        ${field('Descripción / notas', `<textarea class="textarea-control" name="notes" maxlength="2000">${esc(event.notes || '')}</textarea>`, true)}
        ${field('Nota final', `<textarea class="textarea-control" name="finalNote" maxlength="1000" placeholder="Una frase para recordar…">${esc(event.finalNote || '')}</textarea>`, true)}
        <div class="field full"><span class="field-label">Fotos · ${state.modalPhotoDraft.length}/5</span><div id="detail-photos">${photosHtml}</div></div>
      </div><div class="sheet-actions"><button class="secondary-button" type="button" data-action="close-modal">Cerrar</button><button class="primary-button" type="submit">Guardar cambios</button></div></form>
      <div class="detail-meta-grid"><div class="detail-stat"><span>Inicio</span><strong>${start}</strong></div><div class="detail-stat"><span>Fin</span><strong>${end}</strong></div><div class="detail-stat"><span>Duración</span><strong>${duration}</strong></div><div class="detail-stat"><span>Alcohol y bebidas</span><strong>${alcoholTotal} consumos</strong></div><div class="detail-stat"><span>Gasto</span><strong>${currency(event.spend)}</strong></div><div class="detail-stat"><span>Consumos por hora</span><strong>${event.closed && durationMs(event) ? (eventTotal(event) / (durationMs(event) / 3600000)).toFixed(1) : '—'}</strong></div></div>
      <div class="card card-pad mt12"><div class="card-head"><h3>Desglose exacto</h3></div>${breakdown.length ? `<p class="small subtle">${breakdown.join(' · ')}</p>` : '<div class="empty-inline">Sin consumiciones</div>'}</div>
      <div class="card card-pad mt12"><div class="card-head"><h3>Línea de tiempo</h3><span class="subtle small">${itemRows.length} entradas</span></div>${timeline}<div class="sheet-actions mt12"><button class="secondary-button" data-action="choose-from-detail" data-category="cocktail" data-event="${esc(event.id)}">＋ Cubata</button><button class="secondary-button" data-action="choose-from-detail" data-category="shot" data-event="${esc(event.id)}">＋ Chupito</button></div></div>
      <button class="danger-button full mt16" data-action="delete-event" data-event="${esc(event.id)}">Eliminar evento</button>`);
  }

  function openEditItem(eventId, itemId) {
    const event = getEventById(eventId);
    const item = event && eventItems(event).find(entry => entry.id === itemId);
    if (!event || !item) return;
    const categories = Object.keys(CATEGORIES).map(category => ({ value:category, label:`${CATEGORIES[category].emoji} ${CATEGORIES[category].label}` }));
    setModal(`<div class="sheet-handle"></div><header class="sheet-head"><div><p class="eyebrow">Ajustar registro</p><h2>Editar consumo</h2><p>Cambia el tipo, nombre u hora.</p></div><button class="sheet-close" data-action="close-modal">×</button></header><form id="edit-item-form" data-event="${esc(eventId)}" data-item="${esc(itemId)}"><div class="form-grid">${field('Categoría', `<select class="select-control" name="category">${selectOptions(categories,item.category)}</select>`)}${input('kind','Tipo / nombre',item.kind || '','text','maxlength="60" placeholder="Opcional"')}${field('Hora',`<input class="control" name="timestamp" type="datetime-local" value="${dateInput(item.timestamp)}" required>`,true)}</div><div class="sheet-actions"><button class="secondary-button" type="button" data-action="back-to-detail" data-event="${esc(eventId)}">Volver</button><button class="primary-button" type="submit">Guardar consumo</button></div></form>`);
  }

  function durationAverage(events) {
    const closed = events.filter(event => event.closed && validDate(event.endAt) && validDate(event.startAt));
    return closed.length ? closed.reduce((sum, event) => sum + durationMs(event), 0) / closed.length : 0;
  }
  function filterStatsEvents() {
    let events = state.events.filter(event => event.closed);
    if (state.statsYear !== 'all') events = events.filter(event => yearOf(event) === state.statsYear);
    if (state.statsType !== 'all') events = events.filter(event => event.type === state.statsType);
    return events;
  }
  function monthlyChart(events) {
    const monthly = Array.from({ length: 12 }, () => ({ party: 0, outing: 0, items: 0 }));
    events.forEach(event => { const date = validDate(event.startAt); if (date) { monthly[date.getMonth()][event.type === 'party' ? 'party' : 'outing']++; monthly[date.getMonth()].items += eventTotal(event); } });
    const max = Math.max(1, ...monthly.map(item => item.party + item.outing));
    const labels = ['E','F','M','A','M','J','J','A','S','O','N','D'];
    const width = 310, height = 145, left = 5, bottom = 22, chartHeight = 105, barWidth = 12, gap = 12;
    const bars = monthly.map((item, index) => {
      const total = item.party + item.outing;
      const totalH = total ? Math.max(2, total / max * chartHeight) : 1;
      const partyH = total ? totalH * item.party / total : 0;
      const x = left + index * (barWidth + gap);
      return `<rect x="${x}" y="${bottom + chartHeight - partyH}" width="${barWidth}" height="${partyH}" rx="4" fill="#ffba57"/><rect x="${x}" y="${bottom + chartHeight - totalH}" width="${barWidth}" height="${totalH - partyH}" rx="4" fill="#a68aff"/><text class="chart-label" x="${x + 6}" y="${height - 3}" text-anchor="middle">${labels[index]}</text>`;
    }).join('');
    const grid = [0,.5,1].map(fraction => `<line class="chart-grid" x1="0" x2="310" y1="${bottom + chartHeight - fraction * chartHeight}" y2="${bottom + chartHeight - fraction * chartHeight}"/>`).join('');
    const itemMax = Math.max(1, ...monthly.map(item => item.items));
    const itemBars = monthly.map((item,index) => { const itemHeight = item.items ? Math.max(2,item.items/itemMax*chartHeight) : 1; const x = left + index * (barWidth + gap); return `<rect x="${x}" y="${bottom + chartHeight - itemHeight}" width="${barWidth}" height="${itemHeight}" rx="4" fill="#ff765e" opacity="${item.items ? '.9' : '.22'}"/>`; }).join('');
    return `<svg class="chart-svg" viewBox="0 ${bottom} ${width} ${height-bottom}" role="img" aria-label="Eventos registrados por mes">${grid}${bars}</svg><div class="small subtle">🟠 Fiestas &nbsp; 🟣 Salidas</div><svg class="chart-svg mt8" viewBox="0 ${bottom} ${width} ${height-bottom}" role="img" aria-label="Consumos totales por mes">${grid}${itemBars}${labels.map((label,index)=>`<text class="chart-label" x="${left+index*(barWidth+gap)+6}" y="${height-3}" text-anchor="middle">${label}</text>`).join('')}</svg><div class="small subtle">🔴 Consumiciones registradas por mes</div>`;
  }
  function categoryChart(events) {
    const values = Object.keys(CATEGORIES).map(category => ({ category, value: events.reduce((sum, event) => sum + count(event, category), 0) }));
    const total = values.reduce((sum, row) => sum + row.value, 0) || 1;
    const colors = ['#ffba57','#a68aff','#ff765e','#67d4a3','#63b8d5'];
    return `<div class="rank-list">${values.map((row, index) => `<div class="rank-row"><span class="rank-name">${CATEGORIES[row.category].emoji} ${CATEGORIES[row.category].short} · ${row.value}</span><span class="rank-percent">${Math.round(row.value / total * 100)}%</span><div class="rank-track"><span style="width:${Math.max(row.value ? 4 : 0, row.value / total * 100)}%;background:${colors[index]}"></span></div></div>`).join('')}</div>`;
  }
  function hourChart(events) {
    const hours = Array.from({ length: 24 }, () => 0);
    events.forEach(event => eventItems(event).forEach(item => { const date = validDate(item.timestamp); if (date) hours[date.getHours()]++; }));
    const max = Math.max(1, ...hours), width = 310, height = 125, chartHeight = 90, bottom = 103, bw = 7, gap = 5;
    const bars = hours.map((amount, hour) => { const barHeight = amount ? Math.max(2, amount / max * chartHeight) : 1; const x = 4 + hour * (bw + gap); return `<rect x="${x}" y="${bottom - barHeight}" width="${bw}" height="${barHeight}" rx="3" fill="${hour >= 22 || hour < 4 ? '#ffba57' : '#a68aff'}" opacity="${amount ? '.92' : '.22'}"/>${hour % 4 === 0 ? `<text class="chart-label" x="${x + 3}" y="119" text-anchor="middle">${String(hour).padStart(2,'0')}</text>` : ''}`; }).join('');
    return `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Consumos por hora del día"><line class="chart-grid" x1="0" x2="310" y1="${bottom}" y2="${bottom}"/>${bars}</svg>`;
  }
  function favorites(events, category) {
    const map = new Map();
    events.forEach(event => eventItems(event).filter(item => item.category === category).forEach(item => { const key = item.kind || CATEGORIES[category].label; map.set(key, (map.get(key) || 0) + 1); }));
    const entries = [...map.entries()].sort((a,b) => b[1] - a[1]).slice(0, 5);
    const total = [...map.values()].reduce((sum, value) => sum + value, 0) || 1;
    if (!entries.length) return '<div class="empty-inline">Aún faltan datos para este ranking.</div>';
    return `<div class="rank-list">${entries.map(([name, value]) => `<div class="rank-row"><span class="rank-name">${esc(name)}</span><span class="rank-percent">${Math.round(value / total * 100)}%</span><div class="rank-track"><span style="width:${Math.max(4,value / total * 100)}%"></span></div></div>`).join('')}</div>`;
  }
  function renderStats() {
    const host = $('#stats-view');
    const years = [...new Set(state.events.map(yearOf).filter(year => year !== '—'))].sort((a,b) => b-a);
    const yearOptions = [{ value: String(nowYear), label: 'Año actual' }, ...years.filter(year => year !== String(nowYear)).map(year => ({ value: year, label: year })), { value: 'all', label: 'Histórico total' }];
    if (!yearOptions.some(option => option.value === state.statsYear)) state.statsYear = String(nowYear);
    const events = filterStatsEvents();
    const parties = events.filter(event => event.type === 'party');
    const outings = events.filter(event => event.type === 'outing');
    const totals = Object.fromEntries(Object.keys(CATEGORIES).map(category => [category, events.reduce((sum, event) => sum + count(event, category), 0)]));
    const spendEvents = events.filter(event => Number(event.spend) > 0);
    const spendTotal = spendEvents.reduce((sum, event) => sum + Number(event.spend || 0), 0);
    const lastParty = sortEvents(parties)[0];
    const sinceParty = lastParty ? Math.max(0, Math.floor((Date.now() - new Date(lastParty.startAt).getTime()) / 86400000)) : null;
    const activeMonths = new Set(events.map(event => (event.startAt || '').slice(0,7))).size;
    const avgOutings = activeMonths ? outings.length / activeMonths : 0;
    const average = category => events.length ? totals[category] / events.length : 0;
    const averageByType = (category,type) => { const subset = events.filter(event=>event.type===type); return subset.length ? subset.reduce((sum,event)=>sum+count(event,category),0)/subset.length : 0; };
    const dayCounts = Array.from({length:7}, () => 0);
    events.forEach(event => { const date = validDate(event.startAt); if (date) dayCounts[(date.getDay()+6)%7]++; });
    const favoriteDayIndex = dayCounts.indexOf(Math.max(...dayCounts));
    const favoriteDay = events.length && Math.max(...dayCounts) ? ['lunes','martes','miércoles','jueves','viernes','sábado','domingo'][favoriteDayIndex] : '—';
    const biggest = events.reduce((best,event) => !best || eventTotal(event) > eventTotal(best) ? event : best, null);
    const longest = events.filter(event => event.closed).reduce((best,event) => !best || durationMs(event) > durationMs(best) ? event : best, null);
    const mostExpensive = events.filter(event => Number(event.spend) > 0).reduce((best,event) => !best || Number(event.spend) > Number(best.spend) ? event : best, null);
    const bestRated = events.filter(event => event.rating).reduce((best,event) => !best || Number(event.rating) > Number(best.rating) ? event : best, null);
    const typeOptions = [{ value:'all', label:'Todo' }, { value:'party', label:'Solo fiestas' }, { value:'outing', label:'Solo salidas' }];
    host.innerHTML = `<div class="page-heading"><div><p class="eyebrow">Momentos, en números</p><h1 id="stats-title">Estadísticas</h1></div><button class="secondary-button" data-action="open-wrapped">✦ Wrapped</button></div>
      <div class="stats-filter"><select class="select-control" id="stats-year">${selectOptions(yearOptions,state.statsYear)}</select><select class="select-control" id="stats-type">${selectOptions(typeOptions,state.statsType)}</select></div>
      ${events.length ? `<div class="kpi-grid">
        ${kpi('✦', events.length, 'Eventos', `${parties.length} fiestas · ${outings.length} salidas`, true)}
        ${kpi('◷', sinceParty == null ? '—' : sinceParty, sinceParty == null ? 'Días desde fiesta' : 'Días desde fiesta', sinceParty == null ? 'Registra una fiesta para empezar' : 'desde tu última fiesta')}
        ${kpi('↗', avgOutings.toFixed(1), 'Salidas / mes', `${outings.length} salidas en ${activeMonths || 0} meses`)}
        ${kpi('€', spendTotal ? currency(spendTotal) : '—', 'Gasto total', spendEvents.length ? `${currency(spendTotal / spendEvents.length)} de media` : 'Sin gastos apuntados')}
        ${kpi('🍺', totals.beer, 'Cervezas', `${average('beer').toFixed(1)} por evento`)}
        ${kpi('🍹', totals.cocktail, 'Cubatas', `${average('cocktail').toFixed(1)} por evento`)}
        ${kpi('🥃', totals.shot, 'Chupitos', `${average('shot').toFixed(1)} por evento`)}
        ${kpi('⏱', durationAverage(events) ? durationText(durationAverage(events)) : '—', 'Duración media', 'en eventos cerrados')}
      </div>
      <div class="section card chart-card"><h3>Tu año, mes a mes</h3>${monthlyChart(events)}</div>
      <div class="section card chart-card"><h3>Qué se ha consumido</h3>${categoryChart(events)}</div>
      <div class="section card chart-card"><h3>Tu franja de consumo</h3>${hourChart(events)}<p class="subtle small mt8">Horas locales · se ilumina tu actividad nocturna</p></div>
      <div class="section card card-pad"><div class="card-head"><h3>Medias comparativas</h3><span class="subtle small">por evento</span></div><div class="rank-list">${[['Cubatas','cocktail'],['Cervezas','beer'],['Chupitos','shot']].map(([label,category])=>`<div class="rank-row"><span class="rank-name">${label} · Fiesta ${averageByType(category,'party').toFixed(1)} &nbsp; / &nbsp; Salida ${averageByType(category,'outing').toFixed(1)}</span><span class="rank-percent">${average(category).toFixed(1)} total</span><div class="rank-track"><span style="width:${Math.min(100,average(category)*12)}%"></span></div></div>`).join('')}</div></div>
      <div class="section card card-pad"><div class="card-head"><h3>Favoritos</h3></div><p class="field-label">Cubata favorito</p>${favorites(events,'cocktail')}<div class="divider"></div><p class="field-label">Chupito favorito</p>${favorites(events,'shot')}</div>
      <div class="section card card-pad"><div class="card-head"><h3>Récords y curiosidades</h3></div><div class="record-grid"><div class="record"><span class="record-icon">🔥</span><strong>${esc(biggest?.title || '—')}</strong><span>${biggest ? `${eventTotal(biggest)} consumiciones` : 'Más consumiciones'}</span></div><div class="record"><span class="record-icon">🌙</span><strong>${esc(longest?.title || '—')}</strong><span>${longest ? durationText(durationMs(longest)) : 'Noche más larga'}</span></div><div class="record"><span class="record-icon">💸</span><strong>${esc(mostExpensive?.title || '—')}</strong><span>${mostExpensive ? currency(mostExpensive.spend) : 'Noche más cara'}</span></div><div class="record"><span class="record-icon">⭐</span><strong>${esc(bestRated?.title || '—')}</strong><span>${bestRated ? `${bestRated.rating}/5 estrellas` : 'Mejor valorada'}</span></div><div class="record"><span class="record-icon">📅</span><strong>${favoriteDay}</strong><span>Día favorito para salir</span></div><div class="record"><span class="record-icon">🍸</span><strong>${average('cocktail').toFixed(1)} / ${parties.length ? (parties.reduce((s,e)=>s+count(e,'cocktail'),0)/parties.length).toFixed(1) : '0'}</strong><span>Cubatas / evento · fiesta</span></div></div></div>` : `<div class="empty-state"><div class="empty-art">✧</div><h2>Aquí aparecerán tus datos</h2><p>Registra y cierra algunas noches para descubrir tus patrones, favoritos y récords.</p><button class="primary-button" data-tab="home">＋ Empezar una noche</button></div>`}`;
  }
  function kpi(icon, value, label, note, featured = false) {
    return `<article class="kpi-card ${featured ? 'featured' : ''}"><span>${icon}</span><div class="kpi-value">${esc(value)}</div><div class="kpi-label">${esc(label)}</div><div class="kpi-note">${esc(note)}</div></article>`;
  }

  function renderSettings() {
    const host = $('#settings-view');
    const customCocktails = state.settings.custom.cocktail || [];
    const customShots = state.settings.custom.shot || [];
    const sampleCount = state.events.filter(event => event.sampleData).length;
    host.innerHTML = `<div class="page-heading"><div><p class="eyebrow">Todo queda en tu dispositivo</p><h1 id="settings-title">Ajustes</h1></div><span class="subtle small">Privado · local</span></div>
      <div class="settings-group"><div class="settings-row"><div><strong>Moneda</strong><p>Se usa en gastos y estadísticas.</p></div><select class="select-control" id="currency-setting"><option value="€" ${state.settings.currency === '€' ? 'selected' : ''}>€ EUR</option><option value="$" ${state.settings.currency === '$' ? 'selected' : ''}>$ USD</option><option value="£" ${state.settings.currency === '£' ? 'selected' : ''}>£ GBP</option><option value="¥" ${state.settings.currency === '¥' ? 'selected' : ''}>¥ JPY</option></select></div><div class="settings-row"><div><strong>Almacenamiento</strong><p>Fotos comprimidas, guardadas en IndexedDB.</p></div><span class="badge">En este iPhone</span></div></div>
      <div class="settings-group"><div class="card-head"><h3>Datos y copias</h3></div><button class="settings-action" data-action="export-backup"><span class="settings-action-icon">⇧</span><span><strong>Exportar copia de seguridad</strong><small>Descarga tus eventos y fotos en un JSON.</small></span></button><label class="settings-action file-label"><span class="settings-action-icon">⇩</span><span><strong>Importar copia de seguridad</strong><small>Restaura o fusiona un archivo JSON.</small></span><input id="import-file" type="file" accept=".json,application/json"></label></div>
      <div class="settings-group"><div class="card-head"><h3>Opciones personalizadas</h3></div><p class="subtle small">Los nombres que guardes desde “Otro” aparecerán aquí.</p><p class="field-label mt12">Cubatas</p>${customCocktails.length ? `<div class="custom-list">${customCocktails.map((name,index) => `<span class="custom-chip">${esc(name)}<button data-action="remove-custom" data-category="cocktail" data-index="${index}" aria-label="Eliminar ${esc(name)}">×</button></span>`).join('')}</div>` : '<div class="empty-inline">Todavía no tienes cubatas personalizados.</div>'}<p class="field-label mt16">Chupitos</p>${customShots.length ? `<div class="custom-list">${customShots.map((name,index) => `<span class="custom-chip">${esc(name)}<button data-action="remove-custom" data-category="shot" data-index="${index}" aria-label="Eliminar ${esc(name)}">×</button></span>`).join('')}</div>` : '<div class="empty-inline">Todavía no tienes chupitos personalizados.</div>'}</div>
      <div class="settings-group"><div class="card-head"><h3>Probar la app</h3></div><p class="subtle small">Añade noches de ejemplo para ver cómo se llenan tus estadísticas. Puedes quitarlas después desde aquí.</p><div class="two-controls mt12"><button class="secondary-button" data-action="load-samples">Cargar ejemplos</button><button class="danger-button" data-action="remove-samples" ${sampleCount ? '' : 'disabled'}>Borrar ${sampleCount ? `${sampleCount} ejemplos` : 'ejemplos'}</button></div></div>
      <div class="notice">Tus eventos y fotos no se envían a ningún servidor. Para moverlos a otro dispositivo, usa una copia de seguridad y guárdala en Archivos o iCloud.</div>
      <p class="subtle small right mt16">Noche a Noche · PWA sin conexión</p>`;
  }

  async function compressImage(file) {
    if (!file || !file.type.startsWith('image/')) throw new Error('Elige un archivo de imagen.');
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('No se pudo leer esta imagen.')); img.src = url;
      });
      const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#111'; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.75);
    } finally { URL.revokeObjectURL(url); }
  }
  async function handlePhotoInput(inputElement) {
    const target = inputElement.dataset.photoTarget;
    const event = getEventById(inputElement.dataset.event);
    const files = Array.from(inputElement.files || []);
    if (!files.length) return;
    try {
      if (target === 'modal') {
        for (const file of files) {
          if (state.modalPhotoDraft.length >= 5) break;
          state.modalPhotoDraft.push(await compressImage(file));
        }
        const container = $('#detail-photos');
        if (container) container.innerHTML = renderPhotos(state.modalPhotoDraft, 'modal', state.modalPhotoEventId);
      } else if (event) {
        const photos = [...(event.photos || [])];
        for (const file of files) {
          if (photos.length >= 5) break;
          photos.push(await compressImage(file));
        }
        event.photos = photos;
        await saveEvent(event);
        toast('Foto guardada');
      }
      if (files.length > 5) toast('Se guardan hasta 5 fotos por evento');
    } catch (error) { toast(error.message || 'No se pudo guardar la foto'); }
    finally { inputElement.value = ''; }
  }

  function openCloseEvent() {
    const event = activeEvent();
    if (!event) return;
    setModal(`<div class="sheet-handle"></div><header class="sheet-head"><div><p class="eyebrow">Guardar la noche</p><h2>Cerrar ${event.type === 'party' ? 'fiesta' : 'salida'}</h2><p>Si quieres, deja el resumen para el tú de mañana.</p></div><button class="sheet-close" data-action="close-modal">×</button></header><form id="close-event-form" data-event="${esc(event.id)}"><div class="form-grid">${field('Hora de fin', `<input class="control" name="endAt" type="datetime-local" value="${localInputValue()}" required>`)}${field(`Gasto total (${esc(state.settings.currency)})`, `<input class="control" name="spend" type="number" min="0" step="0.5" inputmode="decimal" value="${esc(event.spend || '')}" placeholder="0">`)}${field('Valoración de la noche', `<div class="stars">${[1,2,3,4,5].map(value => `<button type="button" class="star-button ${value <= Number(event.rating || 0) ? 'active' : ''}" data-rate="${value}" aria-label="${value} estrellas">★</button>`).join('')}</div><input type="hidden" name="rating" value="${Number(event.rating || 0)}">`, true)}${field('Nota final', `<textarea class="textarea-control" name="finalNote" placeholder="¿Qué quieres recordar?">${esc(event.finalNote || '')}</textarea>`, true)}</div><div class="sheet-actions"><button class="secondary-button" type="button" data-action="close-modal">Seguir la noche</button><button class="primary-button" type="submit">Cerrar y guardar</button></div></form>`);
  }
  function openWrapped() {
    const events = filterStatsEvents();
    const yearLabel = state.statsYear === 'all' ? 'Tu historia completa' : `Tu ${state.statsYear}`;
    if (!events.length) { toast('Aún no hay noches cerradas para resumir'); return; }
    const totalItems = events.reduce((sum,event) => sum + eventTotal(event), 0);
    const totalSpend = events.reduce((sum,event) => sum + Number(event.spend || 0), 0);
    const favorite = (category) => {
      const map = new Map(); events.forEach(event => eventItems(event).filter(item => item.category === category).forEach(item => map.set(item.kind || CATEGORIES[category].label,(map.get(item.kind || CATEGORIES[category].label)||0)+1)));
      return [...map.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0] || '—';
    };
    const top = [...events].sort((a,b)=>eventTotal(b)-eventTotal(a))[0];
    setModal(`<div class="sheet-handle"></div><div class="wrapped"><div class="wrapped-head"><p class="eyebrow">NOCHE A NOCHE PRESENTA</p><h2 class="wrapped-title">${esc(yearLabel)}<br>en luces.</h2><span class="wrapped-subtitle">Un pequeño recuerdo de tus salidas</span></div><div class="wrapped-hero"><strong>${events.length}</strong><span>noches que ya forman parte de tu historia ✦</span></div><div class="wrapped-grid"><div class="wrapped-cell"><strong>${totalItems}</strong><span>consumiciones registradas</span></div><div class="wrapped-cell"><strong>${events.filter(event=>event.type==='party').length} / ${events.filter(event=>event.type==='outing').length}</strong><span>fiestas / salidas</span></div><div class="wrapped-cell"><strong>${esc(favorite('cocktail'))}</strong><span>cubata más repetido</span></div><div class="wrapped-cell"><strong>${esc(top?.title || '—')}</strong><span>noche con más consumos</span></div><div class="wrapped-cell"><strong>${totalSpend ? currency(totalSpend) : '—'}</strong><span>gasto anotado</span></div><div class="wrapped-cell"><strong>${durationAverage(events) ? durationText(durationAverage(events)) : '—'}</strong><span>duración media</span></div></div><p class="wrapped-signoff">Hecho de noches, canciones y buenos recuerdos · Noche a Noche</p></div><div class="sheet-actions"><button class="secondary-button" data-action="close-modal">Listo</button><button class="primary-button" data-action="close-modal">Captura tu resumen</button></div>`);
  }

  function download(filename, contents, type) {
    const blob = new Blob([contents], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportBackup() {
    const payload = { app: 'noche-a-noche', version: 1, exportedAt: new Date().toISOString(), settings: state.settings, events: state.events };
    const json = JSON.stringify(payload);
    download(`noche-a-noche-${new Date().toISOString().slice(0,10)}.json`, json, 'application/json');
    toast(`Copia lista · ${(json.length / 1024 / 1024).toFixed(1)} MB`);
  }
  async function importBackup(file) {
    try {
      const payload = JSON.parse(await file.text());
      const incoming = Array.isArray(payload) ? payload : payload.events;
      if (!Array.isArray(incoming) || !incoming.every(event => event && typeof event.id === 'string' && Array.isArray(event.items))) throw new Error('Este archivo no contiene una copia válida de Noche a Noche.');
      setModal(`<div class="sheet-handle"></div><header class="sheet-head"><div><p class="eyebrow">Importar datos</p><h2>¿Cómo quieres importarlos?</h2><p>El archivo tiene ${incoming.length} eventos. Las fotos se restaurarán desde el JSON.</p></div><button class="sheet-close" data-action="close-modal">×</button></header><button class="settings-action" data-action="import-merge"><span class="settings-action-icon">＋</span><span><strong>Fusionar con lo que ya hay</strong><small>Los eventos con el mismo ID se actualizan.</small></span></button><button class="settings-action" data-action="import-replace"><span class="settings-action-icon">⇄</span><span><strong>Reemplazar todos los datos</strong><small>Vacía el historial actual y carga este respaldo.</small></span></button>`);
      state.pendingImport = { incoming, settings: payload.settings };
    } catch (error) { toast(error.message || 'No se pudo leer la copia'); }
  }
  async function applyImport(replace) {
    const pending = state.pendingImport;
    if (!pending) return;
    try {
      const clean = pending.incoming.map(event => ({ ...event, closed: Boolean(event.closed), items: Array.isArray(event.items) ? event.items : [], photos: Array.isArray(event.photos) ? event.photos : [] }));
      if (replace) await NocheDB.clearEvents();
      await NocheDB.saveEvents(clean);
      if (pending.settings) { state.settings = { ...structuredCloneSafe(DEFAULT_SETTINGS), ...pending.settings }; await NocheDB.saveSettings(state.settings); }
      state.pendingImport = null; closeModal(); await reload(); toast(`${clean.length} eventos importados`);
    } catch (error) { toast(error.message || 'No se pudo importar'); }
  }
  function sampleEvents() {
    const titles = ['Tardeo con amigos','Santo Tomás','Noche de verano','Cena y luego copas','Fiestas del barrio','Viernes sin prisa','Concierto en directo','Cumple de Alex','Txosnas','Vuelta a casa tarde','Cena de cuadrilla','Noche de improvisar'];
    const places = ['Casco Viejo','Txosnas','Centro','La plaza','Sala pequeña','En casa','Puerto','Por ahí'];
    const cocktailKinds = ['Roncola','Vodka Redbull','Ginebra Limón','Whiskey Cola'];
    const shotKinds = ['Tequila','Jäger','Tekifresi'];
    return titles.map((title,index) => {
      const date = new Date(); date.setDate(date.getDate() - (index * 19 + 3)); date.setHours(19 + index % 4, (index * 7) % 60, 0, 0);
      const end = new Date(date.getTime() + (3 + index % 5) * 3600000);
      const items = [];
      const add = (category, kind, n) => { for (let i=0;i<n;i++) { const timestamp = new Date(date.getTime() + (i + 1) * (end - date) / (n + 1)); items.push({ id:id(),category,kind:kind || null,timestamp:timestamp.toISOString() }); } };
      add('beer',null,1 + index % 5); add('cocktail',cocktailKinds[index % cocktailKinds.length],index % 4); add('shot',shotKinds[index % shotKinds.length],index % 3); if (index % 3 === 0) add('hookah',null,1); if (index % 4 === 0) add('joint',null,1);
      return { id:id(),type:index % 4 === 0 ? 'outing' : 'party',title,place:places[index % places.length],startAt:date.toISOString(),endAt:end.toISOString(),closed:true,spend:12 + index * 3.5,rating:3 + index % 3,notes:'Una noche para recordar.',finalNote:index % 2 ? 'Buen ambiente y muchas risas.' : '',photos:[],items,sampleData:true,createdAt:date.toISOString(),updatedAt:new Date().toISOString() };
    });
  }

  document.addEventListener('click', async event => {
    const tab = event.target.closest('[data-tab]');
    if (tab && tab.dataset.tab) { switchTab(tab.dataset.tab); return; }
    const actionElement = event.target.closest('[data-action]');
    if (!actionElement || actionElement.dataset.action === 'backdrop-close') {
      if (actionElement && event.target === actionElement) { closeModal(); return; }
      const pick = event.target.closest('[data-pick-type]');
      if (pick) { $$('.type-option').forEach(option => option.classList.toggle('active', option === pick)); $('[name="type"]', $('#create-event-form')).value = pick.dataset.pickType; return; }
      const rate = event.target.closest('[data-rate]');
      if (rate) { const form = rate.closest('form'); if (!form) return; $('[name="rating"]', form).value = rate.dataset.rate; $$('.star-button', form).forEach(button => button.classList.toggle('active', Number(button.dataset.rate) <= Number(rate.dataset.rate))); return; }
      const choice = event.target.closest('[data-choice]');
      if (choice) { await addChosen(choice.dataset.category, choice.dataset.choice, choice.dataset.event || null); return; }
      const other = event.target.closest('[data-choice-other]');
      if (other) { openOther(other.dataset.category, other.dataset.event || null); return; }
      const year = event.target.closest('[data-history-year]');
      if (year) { state.historyYear = year.dataset.historyYear; renderHistory(); return; }
      const type = event.target.closest('[data-history-type]');
      if (type) { state.historyType = type.dataset.historyType; renderHistory(); return; }
      return;
    }
    const action = actionElement.dataset.action;
    if (action === 'backdrop-close' && event.target === actionElement) { closeModal(); return; }
    if (action === 'close-modal') { closeModal(); return; }
    if (action === 'new-event') { openCreateEvent(); return; }
    if (action === 'edit-active') { const active = activeEvent(); if (active) openDetail(active.id); return; }
    if (action === 'add-beer') { await addByAction('beer'); return; }
    if (action === 'add-joint') { await addByAction('joint'); return; }
    if (action === 'add-hookah') { await addByAction('hookah'); return; }
    if (action === 'choose-cocktail') { openChoice('cocktail'); return; }
    if (action === 'choose-shot') { openChoice('shot'); return; }
    if (action === 'close-event') { openCloseEvent(); return; }
    if (action === 'undo') { const undo = window.__lastUndo; window.__lastUndo = null; toastRoot.innerHTML = ''; if (undo) await undo(); return; }
    if (action === 'remove-item') { await removeItem(getEventById(actionElement.dataset.event), actionElement.dataset.item, true); return; }
    if (action === 'minus-kind') {
      const ev = getEventById(actionElement.dataset.event);
      const item = eventItems(ev).filter(entry => entry.category === actionElement.dataset.category && (entry.kind || '') === actionElement.dataset.kind).sort((a,b)=>new Date(b.timestamp)-new Date(a.timestamp))[0];
      if (item) await removeItem(ev,item.id,true);
      return;
    }
    if (action === 'add-kind') { await addItem(getEventById(actionElement.dataset.event), actionElement.dataset.category, actionElement.dataset.kind || null, true); return; }
    if (action === 'open-detail') { openDetail(actionElement.dataset.event); return; }
    if (action === 'remove-detail-item') { await removeItem(getEventById(actionElement.dataset.event), actionElement.dataset.item, false); openDetail(actionElement.dataset.event); return; }
    if (action === 'edit-detail-item') { openEditItem(actionElement.dataset.event, actionElement.dataset.item); return; }
    if (action === 'back-to-detail') { openDetail(actionElement.dataset.event); return; }
    if (action === 'choose-from-detail') { openChoice(actionElement.dataset.category, actionElement.dataset.event); return; }
    if (action === 'back-to-choice') { openChoice(actionElement.dataset.category, actionElement.dataset.event); return; }
    if (action === 'delete-event') {
      const ev = getEventById(actionElement.dataset.event);
      if (ev && confirm(`¿Eliminar “${ev.title || 'Noche sin título'}” y sus fotos? Esta acción no se puede deshacer.`) && confirm('Confirma una vez más: ¿borrar este evento definitivamente?')) { await NocheDB.deleteEvent(ev.id); closeModal(); await reload(); toast('Evento eliminado'); }
      return;
    }
    if (action === 'remove-photo') {
      const ev = getEventById(actionElement.dataset.event);
      if (!ev) return;
      if (actionElement.dataset.target === 'modal') {
        state.modalPhotoDraft.splice(Number(actionElement.dataset.index),1);
        const container = $('#detail-photos'); if (container) container.innerHTML = renderPhotos(state.modalPhotoDraft,'modal',ev.id);
      } else {
        ev.photos = (ev.photos || []).filter((_,index)=>index !== Number(actionElement.dataset.index)); await saveEvent(ev);
      }
      return;
    }
    if (action === 'clear-history-filters') { state.search = ''; state.historyYear = 'all'; state.historyType = 'all'; renderHistory(); return; }
    if (action === 'open-wrapped') { openWrapped(); return; }
    if (action === 'export-backup') { exportBackup(); return; }
    if (action === 'import-merge') { await applyImport(false); return; }
    if (action === 'import-replace') { if (confirm('Esto reemplazará los eventos que tienes ahora. ¿Continuar?')) await applyImport(true); return; }
    if (action === 'load-samples') {
      if (confirm('Se añadirán 12 eventos de ejemplo a tu historial. ¿Quieres continuar?')) { const samples = sampleEvents(); await NocheDB.saveEvents(samples); await reload(); toast('12 noches de ejemplo cargadas'); }
      return;
    }
    if (action === 'remove-samples') {
      const samples = state.events.filter(ev=>ev.sampleData);
      if (samples.length && confirm(`¿Borrar ${samples.length} eventos de ejemplo?`)) { await Promise.all(samples.map(ev=>NocheDB.deleteEvent(ev.id))); await reload(); toast('Ejemplos borrados'); }
      return;
    }
    if (action === 'remove-custom') {
      const category = actionElement.dataset.category; const index = Number(actionElement.dataset.index);
      state.settings.custom[category].splice(index,1); await NocheDB.saveSettings(state.settings); renderSettings(); toast('Opción personalizada eliminada'); return;
    }
  });

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    if (form.id === 'create-event-form') {
      const data = new FormData(form);
      const newEvent = { id:id(),type:data.get('type') === 'outing' ? 'outing' : 'party',title:String(data.get('title') || '').trim(),place:String(data.get('place') || '').trim(),startAt:toISO(data.get('startAt')) || new Date().toISOString(),endAt:null,closed:false,spend:0,rating:0,notes:'',finalNote:'',photos:[],items:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString() };
      if (activeEvent()) { toast('Ya tienes una noche en curso'); return; }
      closeModal(); await saveEvent(newEvent); toast('Noche iniciada · ¡a disfrutar!'); return;
    }
    if (form.id === 'other-consumption-form') {
      const data = new FormData(form); const category = form.dataset.category; const kind = String(data.get('kind') || '').trim();
      if (!kind) return;
      if (data.get('favorite')) {
        const values = state.settings.custom[category] || [];
        if (!values.some(value => value.toLocaleLowerCase('es') === kind.toLocaleLowerCase('es')) && !DEFAULT_CHOICES[category].some(value => value.toLocaleLowerCase('es') === kind.toLocaleLowerCase('es'))) { state.settings.custom[category] = [...values,kind]; await NocheDB.saveSettings(state.settings); }
      }
      await addChosen(category,kind,form.dataset.event || null); return;
    }
    if (form.id === 'close-event-form') {
      const ev = getEventById(form.dataset.event); const data = new FormData(form);
      if (!ev) return;
      const endAt = toISO(data.get('endAt'));
      if (!endAt || new Date(endAt) < new Date(ev.startAt)) { toast('La hora de fin tiene que ser posterior al inicio'); return; }
      ev.closed = true; ev.endAt = endAt; ev.spend = Number(data.get('spend') || 0); ev.rating = Number(data.get('rating') || 0); ev.finalNote = String(data.get('finalNote') || '').trim();
      closeModal(); await saveEvent(ev); toast('Noche guardada en el historial'); return;
    }
    if (form.id === 'edit-event-form') {
      const ev = getEventById(form.dataset.event); const data = new FormData(form);
      if (!ev) return;
      const closed = data.get('closed') === 'true'; const startAt = toISO(data.get('startAt')); const endAt = toISO(data.get('endAt'));
      if (!startAt || (closed && !endAt) || (closed && new Date(endAt) < new Date(startAt))) { toast('Revisa las fechas de inicio y fin'); return; }
      if (!closed && state.events.some(other => other.id !== ev.id && !other.closed)) { toast('Ya tienes otro evento abierto; ciérralo antes de reabrir este.'); return; }
      Object.assign(ev,{ title:String(data.get('title') || '').trim(),type:data.get('type') === 'outing' ? 'outing' : 'party',place:String(data.get('place') || '').trim(),closed,startAt,endAt:closed ? endAt : null,spend:Number(data.get('spend') || 0),rating:Number(data.get('rating') || 0),notes:String(data.get('notes') || '').trim(),finalNote:String(data.get('finalNote') || '').trim(),photos:state.modalPhotoDraft ? [...state.modalPhotoDraft] : (ev.photos || []) });
      closeModal(); await saveEvent(ev); toast('Cambios guardados'); return;
    }
    if (form.id === 'edit-item-form') {
      const ev = getEventById(form.dataset.event); const item = ev && eventItems(ev).find(entry => entry.id === form.dataset.item); const data = new FormData(form);
      if (!ev || !item) return;
      const timestamp = toISO(data.get('timestamp'));
      if (!timestamp) { toast('Revisa la hora'); return; }
      item.category = String(data.get('category') || 'beer'); item.kind = String(data.get('kind') || '').trim() || null; item.timestamp = timestamp;
      await saveEvent(ev,false); openDetail(ev.id); toast('Consumo actualizado'); return;
    }
  });

  document.addEventListener('input', event => {
    if (event.target.id === 'history-search') { state.search = event.target.value; const cursor = event.target.selectionStart; renderHistory(); const input = $('#history-search'); input.focus(); input.setSelectionRange(cursor,cursor); }
  });
  document.addEventListener('change', async event => {
    const target = event.target;
    if (target.matches('[data-photo-target]')) { await handlePhotoInput(target); return; }
    if (target.id === 'import-file' && target.files && target.files[0]) { await importBackup(target.files[0]); target.value = ''; return; }
    if (target.id === 'stats-year') { state.statsYear = target.value; renderStats(); return; }
    if (target.id === 'stats-type') { state.statsType = target.value; renderStats(); return; }
    if (target.id === 'currency-setting') { state.settings.currency = target.value; await NocheDB.saveSettings(state.settings); renderSettings(); toast('Moneda actualizada'); return; }
    if (target.dataset.action === 'active-spend' || target.dataset.action === 'active-place' || target.dataset.action === 'active-notes') {
      const active = activeEvent(); if (!active) return;
      if (target.dataset.action === 'active-spend') active.spend = Number(target.value || 0);
      if (target.dataset.action === 'active-place') active.place = target.value.trim();
      if (target.dataset.action === 'active-notes') active.notes = target.value;
      await saveEvent(active,false); return;
    }
  });
  function updateNetworkStatus() {
    const pill = $('#network-status');
    if (!pill) return;
    pill.classList.toggle('is-offline', !navigator.onLine);
    $('span', pill).textContent = navigator.onLine ? 'Offline listo' : 'Sin conexión';
  }
  async function init() {
    try {
      await NocheDB.open();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      await reload();
    } catch (error) {
      $('#home-view').innerHTML = `<div class="empty-state"><div class="empty-art">!</div><h2>No se pudo abrir la app</h2><p>${esc(error.message || 'Error al iniciar el almacenamiento local.')}</p></div>`;
    }
    updateNetworkStatus();
    window.addEventListener('online',updateNetworkStatus); window.addEventListener('offline',updateNetworkStatus);
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Keep the user-facing event handlers independent of browser storage timing.
  window.addEventListener('DOMContentLoaded', init, { once: true });
})();
