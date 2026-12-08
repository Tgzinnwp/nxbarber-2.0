import { animateSelectOptionAfterClosing, api, brand, cash, displayDate, empty, field, gallery, html, icon, initSelectClickFeedback, initSelectOptionKeyboardFeedback, photoSamples, renderNotification, select, time, today } from './ui.js';

export const demoShop = { id:'demo', slug:'estudio-nx', name:'Estúdio NX', description:'Cortes, barba e acabamento.', address:'São Paulo, SP', phone:'', opens:540, closes:1140, plan:'profissional', cycle:'monthly' };
export const demoTeam = [
  { id:'lucas', name:'Lucas Martins', title:'Barbeiro principal', commission:40, active:1 },
  { id:'rafael', name:'Rafael Costa', title:'Barbeiro', commission:35, active:1 },
  { id:'andre', name:'André Nunes', title:'Barbeiro', commission:35, active:1 }
];
export const demoServices = [
  { id:'classico', name:'Corte clássico', duration:30, price:5000, active:1 },
  { id:'barba', name:'Barba completa', duration:30, price:4000, active:1 },
  { id:'combo', name:'Corte + barba', duration:60, price:8000, active:1 },
  { id:'degrade', name:'Degradê', duration:45, price:6000, active:1 }
];
export const demoPhotos = photoSamples.map((photo,index) => ({ ...photo, id:'demo-' + index }));
export const stepDay = (value, offset) => {
  const date = new Date(value + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0,10);
};

export function demoData() {
  const day = today();
  const names = ['Pedro Lima','Marcos Oliveira','João Ribeiro','Bruno Santos','Caio Nunes','Matheus Silva','André Lopes','Leonardo Castro'];
  const bookings = names.map((name,i) => {
    const barber = demoTeam[i % demoTeam.length];
    const service = demoServices[i % demoServices.length];
    const start = 540 + i * 60;
    return { id:'demo-booking-' + i, barber:barber.id, service:service.id, price:service.price, commission:Math.round(service.price * barber.commission / 100), name, phone:'1198765000' + i, day:i < 5 ? day : stepDay(day, -(i-4)), start, end:start + service.duration, status:i < 2 || i > 4 ? 'completed' : 'scheduled' };
  });
  return {
    shop:{...demoShop}, team:demoTeam.map(x => ({...x})), services:demoServices.map(x => ({...x})), bookings, photos:demoPhotos.map(x => ({...x})),
    ledger:[{ id:'demo-ledger-1', kind:'income', title:'Venda de produtos', amount:18000, day }, { id:'demo-ledger-2', kind:'expense', title:'Materiais de atendimento', amount:7500, day:stepDay(day,-2) }]
  };
}

export function localSlots(data, barber, serviceId, day) {
  const service = data.services.find(x => x.id === serviceId);
  if (!service || day < today()) return [];
  const slots = [];
  const current = new Intl.DateTimeFormat('en-GB', {timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format().split(':').map(Number);
  for (let start = data.shop.opens; start + service.duration <= data.shop.closes; start += 15) {
    if (day === today() && start <= current[0]*60+current[1]) continue;
    if (!data.bookings.some(x => x.barber === barber && x.day === day && x.status !== 'cancelled' && x.start < start + service.duration && start < x.end)) slots.push(start);
  }
  return slots;
}

export function bookingFields(data, day = today(), dateField) {
  const max = data.bookingMaxDay ? ` max="${html(data.bookingMaxDay)}"` : '';
  const date = dateField ?? field('Data','day','date',day,`required min="${today()}"${max}`);
  const teams = data.team.filter(x => x.active !== 0);
  const services = data.services.filter(x => x.active !== 0);
  return `<div class="form-grid">${select('Serviço', 'service', [['','Selecione'], ...services.map(x => [x.id, x.name + ' · ' + cash(x.price)])])}
    ${select('Profissional', 'barber', [['','Selecione'], ...teams.map(x => [x.id, x.name])])}
    ${date}
    ${select('Horário', 'start', [['','Preencha acima']])}
    ${field('Nome','name','text','','required autocomplete="name" maxlength="100"')}
    ${field('Telefone com DDD','phone','tel','','required autocomplete="tel" maxlength="24" placeholder="(00) 00000-0000"')}</div><p class="form-error" role="alert"></p>`;
}

const slotRequests = new WeakMap();

export function initBookingSelectFeedback(form) {
  const { service, barber, start: timeField } = form.elements;
  initSelectClickFeedback(service);
  initSelectClickFeedback(barber);
  initSelectClickFeedback(timeField,false);
  if (!CSS.supports('selector(:open)')) return;

  const dialog = form.closest('dialog');
  const fields = [service,barber,timeField];
  for (const field of fields) {
    initSelectOptionKeyboardFeedback(field);
  }

  function handleOutsidePress(event) {
    // Switching to another select can close the picker before pointerup.
    const { button, target } = event;
    if (button !== 0 || !target.matches('select:enabled')) return;
    const field = fields.find(picker=>picker.matches(':open'));
    if (!field || field === timeField || field.contains(target)) return;
    animateSelectOptionAfterClosing(event,field.selectedOptions[0]);
  }

  function handleOutsideRelease(event) {
    if (event.button !== 0 || !event.isPrimary) return;
    const field = fields.find(picker=>picker.matches(':open'));
    if (!field || field.contains(event.target)) return;
    if (field !== timeField && event.target.matches('select:enabled')) return;
    animateSelectOptionAfterClosing(event,field.selectedOptions[0]);
  }
  dialog.addEventListener('mousedown',handleOutsidePress,true);
  dialog.addEventListener('pointerup',handleOutsideRelease,true);
  dialog.addEventListener('close',()=>{
    dialog.removeEventListener('mousedown',handleOutsidePress,true);
    dialog.removeEventListener('pointerup',handleOutsideRelease,true);
  },{once:true});
}

export function syncBookingSubmit(form) {
  if (form.dataset.kind !== 'booking') return;
  const submit = form.closest('dialog')?.querySelector('.dialog-submit');
  if (!submit || submit.form !== form) return;
  const start = form.elements.start;
  submit.disabled = start.disabled || !start.value || submit.getAttribute('aria-busy') === 'true';
}

export async function updateSlots(form, data, demo) {
  const { barber, service, day, start } = form.elements;
  const loading = form.querySelector('[data-slot-loading]');
  const feedback = form.querySelector('[data-slot-feedback]');
  const notice = feedback?.querySelector('[role="alert"]');
  const retry = feedback?.querySelector('[data-retry-slots]');
  const request = Symbol();
  slotRequests.set(form,request);
  const selected = start.value;
  if (feedback) {
    feedback.hidden = true;
    retry.hidden = true;
    notice.replaceChildren();
  }
  const finish = () => {
    start.removeAttribute('aria-busy');
    if (loading) loading.hidden = true;
    syncBookingSubmit(form);
  };
  if (!barber.value || !service.value || !day.value || !day.validity.valid) {
    start.innerHTML = '<option value="">Preencha acima</option>';
    start.disabled = true;
    finish();
    return;
  }
  const query = new URLSearchParams({ barber:barber.value, service:service.value, day:day.value });
  start.disabled = true;
  start.setAttribute('aria-busy','true');
  if (loading) loading.hidden = false;
  start.innerHTML = '<option value="">Buscando…</option>';
  syncBookingSubmit(form);
  try {
    const path = form.dataset.kind === 'booking' ? 'booking/slots' : 'public/' + encodeURIComponent(data.shop.slug) + '/slots';
    const slots = demo ? localSlots(data, barber.value, service.value, day.value) : (await api(path + '?' + query)).slots;
    if (slotRequests.get(form) !== request) return;
    start.innerHTML = `<option value="">${slots.length ? 'Selecione' : 'Sem horários'}</option>` + slots.map(x => `<option value="${x}" ${String(x) === selected ? 'selected' : ''}>${time(x)}</option>`).join('');
    start.disabled = !slots.length;
    if (feedback && !slots.length && !form.querySelector('.form-error .notification-warning')) {
      feedback.hidden = false;
      renderNotification(notice,'Sem horários disponíveis','warning','Escolha outra data ou profissional.');
    }
  } catch {
    if (slotRequests.get(form) !== request) return;
    start.innerHTML = '<option value="">Falha na busca</option>';
    if (feedback) {
      feedback.hidden = false;
      retry.hidden = false;
      renderNotification(notice,'Não foi possível carregar os horários.','error');
    }
  } finally {
    if (slotRequests.get(form) === request) finish();
  }
}

export function bookingForm(data, demoOnly = false) {
  const { services, team } = data;
  return `<div class="panel-card-heading"><h2>Reserve seu horário</h2>${icon('calendar',22)}</div>
      ${demoOnly ? '<p class="form-hint">Agendamento de exemplo. Use dados fictícios.</p>' : ''}
      ${data.bookingAvailable !== false && services.length && team.length
      ? `<form id="public-booking" data-slots>${bookingFields(data)}${data.phoneVerification ? `<button class="btn btn-outline" type="button" data-send-sms>Enviar código por SMS</button>
        ${field('Código recebido por SMS','code','text','','required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{4,10}"')}
        <p role="status" data-sms-status></p>` : ''}<button class="btn btn-primary btn-large" type="submit">${demoOnly ? 'Simular reserva' : 'Confirmar reserva'}</button></form>`
      : empty('calendar','Agenda indisponível','Tente mais tarde.')}`;
}

export function bookingPage(data, demo, demoOnly = false) {
  const { shop, services, team, photos } = data;
  return `<header class="site-header"><div class="frame header-inner">${brand()}<div class="header-actions">${demo ? '<a class="header-login" href="/demo">Painel demo</a>' : ''}<a class="btn btn-primary" href="#agendar">Agendar</a></div></div></header>
  <main class="public-main"><section class="public-hero"><div class="frame public-hero-inner"><div class="eyebrow"><span></span> ${demo ? 'Demonstração' : 'Agendamento online'}</div><h1>${html(shop.name)}</h1>${shop.description ? `<p>${html(shop.description)}</p>` : ''}<div class="public-meta">${shop.address ? `<span>${icon('pin',18)} ${html(shop.address)}</span>` : ''}<span>${icon('clock',18)} ${time(shop.opens)} às ${time(shop.closes)}</span>${shop.phone ? `<a href="tel:${html(shop.phone.replace(/[^+\d]/g,''))}">${icon('phone',18)} ${html(shop.phone)}</a>` : ''}</div></div></section>
  <div class="frame public-layout">
    <section class="panel-card public-form-card" id="agendar" data-scroll-reveal>${bookingForm(data,demoOnly)}</section>
    <div class="public-info"><section class="panel-card" data-scroll-reveal><div class="panel-card-heading"><h2>Serviços</h2>${icon('scissors',21)}</div>${services.length ? services.map(s=>`<div class="service-row"><div><strong>${html(s.name)}</strong><small>${s.duration} min</small></div><strong>${cash(s.price)}</strong></div>`).join('') : '<p>Nenhum serviço cadastrado.</p>'}</section>
    <section class="panel-card" data-scroll-reveal><div class="panel-card-heading"><h2>Equipe</h2>${icon('users',21)}</div>${team.length ? team.map(t=>`<div class="service-row"><div><strong>${html(t.name)}</strong><small>${html(t.title)}</small></div></div>`).join('') : '<p>Nenhum profissional cadastrado.</p>'}</section></div>
  </div>
  ${photos.length ? `<section class="frame public-gallery"><div class="section-heading centered"><h2>Cortes <em>em destaque.</em></h2></div>${gallery(photos, 'public', photos.length > 1 ? 1 : 0, { revealOnScroll:true })}</section>` : ''}
  </main><footer class="public-footer frame"><span>Agendamento por</span> ${brand()}</footer>`;
}

export function bookingConfirmation(result, demo) {
  return `<div class="booking-success"><span class="module-icon">${icon('check',26)}</span><h2 tabindex="-1">${demo ? 'Reserva simulada' : 'Reserva confirmada'}</h2><p>${html(result.service)} com ${html(result.barber)}</p><strong>${displayDate(result.day, {weekday:'long', day:'numeric', month:'long'})} às ${time(result.start)}</strong><button class="btn btn-outline" type="button" data-book-again>Agendar de novo</button></div>`;
}
