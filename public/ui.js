const icons = {
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.2 8.2 20 20M14 14l6-6M8.2 15.8 12 12"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 15h2m4 0h2"/>',
  wallet: '<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V7"/><path d="M22 13h-5a2 2 0 0 0 0 4h5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/><circle cx="9" cy="7" r="4"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/>',
  external: '<path d="M13 5h6v6m0-6-8 8m7 1v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/>',
  play: '<path d="m9 5 12 7-12 7z"/>',
  pause: '<path d="M9 5v14m6-14v14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  warning: '<path d="M10.3 4.4a2 2 0 0 1 3.4 0l8 13.5A2 2 0 0 1 20 21H4a2 2 0 0 1-1.7-3.1zM12 9v4m0 4h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L6 20"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  link: '<path d="M10 13a4 4 0 0 0 6 1l4-4a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6-1l-4 4a4 4 0 0 0 6 6l2-2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 3-.6 2.7-2.5 1.4L3.2 6.4 2 8.6l2 2v2.8l-2 2 1.2 2.2 2.7-.7 2.5 1.4L9 21h3l.6-2.7 2.5-1.4 2.7.7 1.2-2.2-2-2v-2.8l2-2-1.2-2.2-2.7.7-2.5-1.4L12 3z" transform="translate(1 0)"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  edit: '<path d="m15 5 4 4M4 20l4-.8L20 7a2.8 2.8 0 0 0-4-4L4 15z"/>',
  trash: '<path d="M3 6h18m-2 0-1 14H6L5 6m4 0V3h6v3m-5 4v6m4-6v6"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9m-9 5h4"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  phone: '<path d="M5 3h4l2 5-2.5 2a13 13 0 0 0 5.5 5.5l2-2.5 5 2v4c0 1-1 2-2 2A16 16 0 0 1 3 5c0-1 1-2 2-2Z"/>',
  pin: '<path d="M20 10c0 6-8 11-8 11s-8-5-8-11a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  trend: '<path d="m3 17 6-6 4 4 7-7m-5 0h5v5"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H3m10-8h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/>',
};

export const icon = (name, size = 20) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name] ?? ''}</svg>`;
export const html = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
export const brand = (href = '/') => `<a class="brand" href="${href}" aria-label="NxBarber, início"><span class="brand-icon">${icon('scissors', 22)}</span><span>Nx<span class="accent">Barber</span></span></a>`;
export const cash = (amount = 0) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(amount / 100);
export const time = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export const mins = (value) => value.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone:'America/Sao_Paulo' }).format();
export const displayDate = (day, options = { day:'2-digit', month:'short' }) => new Intl.DateTimeFormat('pt-BR', { ...options, timeZone:'UTC' }).format(new Date(day + 'T12:00:00Z'));
export const formatSlug = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55).replace(/-$/g, '');
export const initials = (value) => String(value).trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
export const field = (label, name, type = 'text', value = '', extra = 'required') => `<label class="field"><span>${label}</span><input type="${type}" name="${name}" value="${html(value)}" ${extra}></label>`;
export const responsibleInputs = ({ fullName = '', cpf = '', lastDigits = '' } = {}) =>
  field('Nome completo do responsável','fullName','text',fullName,'required maxlength="120" autocomplete="name"') +
  field('CPF do responsável','cpf','text',cpf,lastDigits ? `maxlength="14" inputmode="numeric" placeholder="Cadastrado · final ${html(lastDigits)}"` : 'required maxlength="14" inputmode="numeric" placeholder="000.000.000-00"');
export const select = (label, name, options, selected = '', extra = '') => `<label class="field"><span>${label}</span><select name="${name}" aria-label="${html(label)}" required${extra ? ' ' + extra : ''}>${options.map(([value, text]) => `<option value="${html(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${html(text)}</option>`).join('')}</select></label>`;

function animateSelectOption(option, withOutline = true) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const outline = withOutline ? {outline:'2px solid var(--text)',outlineOffset:'-2px'} : {};
  option.animate([
    {...outline,scale:'var(--control-press-scale)',backgroundColor:'var(--deep)'},
    {...outline,scale:1,backgroundColor:'var(--raised)'}
  ],{duration:140,easing:'ease-out'});
}

export function initSelectClickFeedback(field, withOptionOutline = true) {
  field.addEventListener('click',({target,detail})=>{
    if (detail && target.matches('option:enabled:checked')) animateSelectOption(target,withOptionOutline);
  });
  if (!CSS.supports('selector(:open)')) return;

  field.addEventListener('mousedown',event=>{
    // The native picker handles a field click on mousedown, including after a tap.
    if (event.button !== 0 || event.target !== field || !field.matches(':open')) return;
    animateSelectOptionAfterClosing(event,field.selectedOptions[0]);
  },true);
}

export function animateSelectOptionAfterClosing(event, option) {
  if (!option?.matches('option:enabled')) return;
  const field = option.closest('select');
  requestAnimationFrame(()=>{
    if (!event.defaultPrevented && option.selected && field.contains(option) && !field.matches(':open')) animateSelectOption(option);
  });
}

export function initSelectOptionKeyboardFeedback(field) {
  if (!CSS.supports('selector(:open)')) return;
  field.addEventListener('keydown',event=>{
    if (event.repeat || event.isComposing || !field.matches(':open')) return;
    if (event.key === 'Enter') animateSelectOptionAfterClosing(event,event.target);
    else if (event.key === 'Escape') animateSelectOptionAfterClosing(event,field.selectedOptions[0]);
  });
}

export function initSelectOutsideClickFeedback(field) {
  if (!CSS.supports('selector(:open)')) return;
  const dialog = field.closest('dialog');
  function handleOutsideRelease(event) {
    if (event.button !== 0 || !event.isPrimary || field.contains(event.target) || !field.matches(':open')) return;
    animateSelectOptionAfterClosing(event,field.selectedOptions[0]);
  }
  dialog.addEventListener('pointerup',handleOutsideRelease,true);
  dialog.addEventListener('close',()=>dialog.removeEventListener('pointerup',handleOutsideRelease,true),{once:true});
}

export function initDialogButtonPressFeedback(button, { touch = false } = {}) {
  const dialog = button.closest('dialog');
  let keyboardPress;
  let keyboardTimer;
  let spaceHeld = false;

  function clearKeyboardPress() {
    clearTimeout(keyboardTimer);
    keyboardPress?.cancel();
    keyboardPress = undefined;
    delete button.dataset.keyboardPressed;
  }

  function animateKeyboardPress(event) {
    if (event.isComposing || event.defaultPrevented || button.disabled) return;
    if (event.repeat || keyboardPress) {
      event.preventDefault();
      return;
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    event.preventDefault();
    button.dataset.keyboardPressed = '';
    const press = button.animate([{scale:'var(--control-press-scale)'},{scale:1}],{
      duration:140,easing:'ease-out',fill:'backwards'
    });
    keyboardPress = press;

    // Let the pressed state render before activating the button.
    function activate() {
      if (keyboardPress !== press) return;
      clearKeyboardPress();
      if (dialog.open && dialog.contains(button) && !button.disabled) button.click();
    }
    // The timeout also handles tabs that stop rendering animation frames.
    keyboardTimer = setTimeout(activate,350);
    press.finished.then(activate,()=>{});
  }

  button.addEventListener('click',clearKeyboardPress);
  button.addEventListener('keydown',event=>{
    if (event.key === 'Enter') animateKeyboardPress(event);
    else if (event.key === ' ' && !event.repeat) {
      spaceHeld = !event.isComposing && !event.defaultPrevented && !button.disabled;
    }
  });
  button.addEventListener('blur',()=>{ spaceHeld = false; });
  button.addEventListener('keyup',event=>{
    if (event.key !== ' ' || !spaceHeld) return;
    spaceHeld = false;
    animateKeyboardPress(event);
  });

  if (!touch) return;

  button.addEventListener('pointerdown',event=>{
    if (event.pointerType === 'touch' && event.isPrimary && !button.disabled) button.dataset.touchPressed = '';
  });
  for (const eventName of ['pointerup','pointercancel','lostpointercapture']) {
    button.addEventListener(eventName,event=>{
      if (event.pointerType === 'touch' && event.isPrimary) delete button.dataset.touchPressed;
    });
  }
}

export const empty = (symbol, title, detail) => `<div class="empty"><span class="module-icon">${icon(symbol)}</span><h3>${title}</h3><p>${detail}</p></div>`;
const loadingIndicator = '<span class="loading-indicator" aria-hidden="true"></span>';
export const loadingStatus = (label) => `<span class="loading-status" role="status">${loadingIndicator}${html(label)}</span>`;

export function pendingButton(button, label) {
  if (!button) return () => {};
  const content = button.innerHTML;
  const wasDisabled = button.disabled;
  button.disabled = true;
  if (label) {
    button.setAttribute('aria-busy','true');
    button.innerHTML = loadingIndicator + html(label);
  }
  return () => {
    if (label) {
      button.removeAttribute('aria-busy');
      button.innerHTML = content;
    }
    button.disabled = wasDisabled;
  };
}
export const photoSamples = ['Taper texturizado', 'Degradê com barba', 'Buzz cut', 'Corte clássico'].map((title,index) => ({ title, src: '/images/corte-' + (index+1) + '.webp' }));
export const publicPath = (slug) => '/b/' + encodeURIComponent(slug);

export function gallery(photos, id, active = 0, { revealOnScroll = false } = {}) {
  if (!photos.length) return '';
  return `<div class="coverflow" data-gallery="${id}" data-index="${active}" ${revealOnScroll ? 'data-scroll-anchor' : ''} tabindex="0" aria-label="Galeria de cortes. Use as setas para navegar.">
    <div class="coverflow-stage">${photos.map((photo, index) => {
      const position = index - active;
      const order = position > 0 ? position * 2 - 1 : -position * 2;
      return `<button type="button" class="coverflow-card ${position === 0 ? 'current' : ''}" data-cover-index="${index}" ${revealOnScroll ? `data-scroll-reveal="${order}"` : ''} style="--offset:${position};--depth:${Math.abs(position)};--direction:${Math.sign(position)}" ${Math.abs(position) > 2 ? 'hidden' : ''} aria-label="${html(photo.title)}" ${position === 0 ? 'aria-current="true"' : ''}><img src="${html(photo.src)}" alt="${html(photo.title)}" loading="lazy"><span>${html(photo.title)}</span></button>`;
    }).join('')}</div>
    ${photos.length > 1 ? `<div class="gallery-controls"><button class="icon-btn" type="button" data-cover-step="-1" aria-label="Imagem anterior">${icon('left')}</button><div class="gallery-dots">${photos.map((photo,index) => `<button type="button" data-cover-index="${index}" class="${index === active ? 'active' : ''}" aria-label="${html(photo.title)}"></button>`).join('')}</div><button class="icon-btn" type="button" data-cover-step="1" aria-label="Próxima imagem">${icon('right')}</button></div>` : ''}
  </div>`;
}

export function advanceGallery(container, target) {
  const cards = [...container.querySelectorAll('.coverflow-card')];
  const index = (target + cards.length) % cards.length;
  container.dataset.index = index;
  cards.forEach((card,i) => {
    const position = i - index;
    card.style.setProperty('--offset', position);
    card.style.setProperty('--depth', Math.abs(position));
    card.style.setProperty('--direction', Math.sign(position));
    card.hidden = Math.abs(position) > 2;
    card.classList.toggle('current', position === 0);
    card.setAttribute('aria-current', String(position === 0));
  });
  container.querySelectorAll('.gallery-dots button').forEach((dot,i) => dot.classList.toggle('active', i === index));
}

export function initGalleryControls(root) {
  root.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    const { dataset } = target;
    const cover = target.closest('[data-gallery]');
    if (cover && ('coverIndex' in dataset || 'coverStep' in dataset)) {
      advanceGallery(cover, 'coverIndex' in dataset ? Number(dataset.coverIndex) : Number(cover.dataset.index) + Number(dataset.coverStep));
    }
  });
  root.addEventListener('keydown', event => {
    const gallery = event.target.closest('[data-gallery]');
    if (!gallery || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    advanceGallery(gallery,Number(gallery.dataset.index)+(event.key === 'ArrowLeft' ? -1 : 1));
  });
}

let toastTimer;
const notificationTypes = {
  success: ['check','Sucesso.'],
  warning: ['warning','Aviso.'],
  info: ['info','Informação.'],
  error: ['alert','Erro.']
};

export function notification(message, type = 'success', detail = '') {
  const [symbol, label] = notificationTypes[type];
  return `<span class="notification notification-${type}">
    <span class="notification-icon">${icon(symbol,18)}</span>
    <span class="sr-only">${label} </span><span class="notification-copy"><span>${html(message)}</span>${detail ? `<small>${html(detail)}</small>` : ''}</span>
  </span>`;
}

export function renderNotification(element, message, type, detail) {
  element.innerHTML = notification(message,type,detail);
}

export function toast(message, type = 'success') {
  const element = document.querySelector('#toast');
  renderNotification(element,message,type);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.replaceChildren(),4200);
}

export function modal(title, body, label, { actionIcon = 'check', submitDisabled = false } = {}) {
  const dialog = document.querySelector('#dialog');
  dialog.classList.toggle('dialog-with-actions',Boolean(label));
  dialog.setAttribute('aria-labelledby','dialog-title');
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2><button type="button" class="icon-btn" data-close aria-label="Fechar">${icon('close')}</button></div>${body}${label ? `<div class="dialog-actions">
    <button type="button" class="btn btn-outline" data-close>Cancelar</button>
    <button type="submit" class="btn btn-outline dialog-submit" form="dialog-form"${submitDisabled ? ' disabled' : ''}>${icon(actionIcon,17)} ${label}</button>
  </div>` : ''}`;
  if (!dialog.open) dialog.showModal();
  return dialog;
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, body) {
  const controller = body === undefined ? new AbortController() : null;
  const timeout = controller && setTimeout(() => controller.abort(), 15000);
  const options = controller ? { signal:controller.signal } : { method:'POST', body: body instanceof FormData ? body : JSON.stringify(body) };
  if (body !== undefined && !(body instanceof FormData)) options.headers = { 'content-type':'application/json' };
  let response, result;
  try {
    response = await fetch('/api/' + path, options);
    result = await response.json();
  } catch (error) {
    if (controller?.signal.aborted) throw new ApiError('O servidor demorou para responder. Tente novamente.', 504);
    if (error instanceof SyntaxError) throw new ApiError('O servidor retornou uma resposta inesperada. Tente novamente.', response.status);
    throw new ApiError('Falha de conexão. Verifique sua internet e tente novamente.', 503);
  } finally {
    if (controller) clearTimeout(timeout);
  }
  if (!response.ok) throw new ApiError(result.error || 'Não foi possível concluir a operação.', response.status);
  return result;
}
