import { initGalleryControls, api, ApiError, brand, cash, displayDate, field, formatSlug, html, icon, initDialogButtonPressFeedback, initSelectClickFeedback, initSelectOptionKeyboardFeedback, initSelectOutsideClickFeedback, loadingStatus, mins, modal, pendingButton, publicPath, renderNotification, responsibleInputs, select, time, toast, today } from './ui.js';
import { landing, plans } from './marketing.js';
import { bookingConfirmation, bookingForm, bookingPage, demoData, initBookingSelectFeedback, localSlots, stepDay, syncBookingSubmit, updateSlots } from './booking.js';
import { agendaSchedule, dashboard, dashboardError, editForm, tabExists } from './dashboard.js';
import { initPanelCalendar, initPanelMonthPicker } from './panel-calendar.js';
import { revealOnScroll } from './scroll-reveal.js';
import { accountEntry } from './account-entry.js';

const root = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const demoOnly = document.documentElement.hasAttribute('data-demo-only');
let url = new URL(location.href);
const state = { tab: url.searchParams.get('aba'), day:today(), month:today().slice(0,7), barber:'', confirming:url.searchParams.get('assinatura') === 'confirmar' };
if (!tabExists(state.tab)) state.tab = 'inicio';
const view = url.pathname.replace(/\/+$/, '') || '/';
const inDashboard = view === '/demo' || view === '/painel';
if (view !== '/') initGalleryControls(root);
const savedMessages = { booking:'Agendamento registrado.', team:'Profissional salvo.', service:'Serviço salvo.', finance:'Lançamento registrado.' };
let data, session;
let dashboardVersion = 0;
let clientSearchTimer;
state.clientPage = 1;
state.search = '';
async function loadDashboard() {
  const version = ++dashboardVersion;
  const params = new URLSearchParams({tab:state.tab,day:state.day,month:state.month,page:state.clientPage});
  const result = state.tab === 'clientes' && state.search
    ? await api('dashboard/clientes?' + params,{search:state.search})
    : await api('dashboard?' + params);
  if (version !== dashboardVersion) return false;
  data = result;
  return true;
}
async function updateDashboard() {
  try {
    if (!demo && !await loadDashboard()) return;
    renderDashboard();
  } catch (error) {
    root.innerHTML = dashboardError(state.tab,error.message);
  }
}
let demo = view === '/demo' || view === '/b/estudio-nx';

function renderDashboard(animate = false) {
  root.innerHTML = dashboard(data,state,demo,session?.local);
  const monthPicker = root.querySelector('[data-panel-month]');
  if (monthPicker) initPanelMonthPicker(monthPicker);
  if (animate) root.querySelector('.workspace-main').classList.add('workspace-enter');
}

function renderAgendaSchedule() {
  root.querySelector('[data-agenda-month]').textContent = displayDate(state.day,{month:'long',year:'numeric'});
  root.querySelector('.agenda-date [data-date]').dataset.date = today();
  root.querySelector('[data-agenda-schedule]').innerHTML = agendaSchedule(data,state);
  root.querySelector('.workspace-success')?.remove();
}

function syncFinanceSubmit(form) {
  if (form.dataset.kind !== 'finance') return;
  const submit = form.closest('dialog')?.querySelector('.dialog-submit');
  if (submit?.form !== form) return;
  const incomplete = [...form.elements].some(field=>field.validity?.valueMissing);
  submit.disabled = incomplete || submit.getAttribute('aria-busy') === 'true';
}

const errorScreen = (title, detail, retry = false) => `<main class="account-layout"><div class="account-card">${brand()}<h1>${title}</h1><p>${html(detail)}</p>${retry ? '<a class="btn btn-primary" href="">Tentar novamente</a>' : ''}<a class="text-link" href="/">Voltar ao início</a></div></main>`;

function renderPublicPage(markup) {
  root.innerHTML = markup;
  revealOnScroll(root);
  if (location.hash) requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
}

function account() {
  if (!session.authenticated) return accountEntry(view === '/cadastro', url.search);
  const selectedPlan = plans.find(x=>x.id === url.searchParams.get('plano')) || plans[1];
  const cycle = url.searchParams.get('ciclo') === 'annual' ? 'annual' : 'monthly';
  return `<main class="account-layout"><div class="account-image" aria-hidden="true"></div><div class="account-card">
    ${brand()}
    <div class="eyebrow"><span></span> Primeiros passos</div>
    <h1>Cadastre sua barbearia.</h1>
    <p>Configure seu espaço e ganhe uma página de agendamento para compartilhar com seus clientes.</p>
    <form method="post" id="signup-form">
      ${field('Nome da barbearia','name','text','','required maxlength="70" placeholder="Ex. Estúdio NX"')}
      ${field('Nome do barbeiro titular','barber','text','','required maxlength="100"')}
      ${responsibleInputs()}
      ${field('Endereço da página','slug','text','','required pattern="[a-z0-9](?:[a-z0-9]|-){1,53}[a-z0-9]" placeholder="minha-barbearia"')}
      <small class="slug-preview">Seu link: /b/<span data-slug-preview>minha-barbearia</span></small>
      <div class="form-grid">${select('Plano','plan',plans.map(x=>[x.id,x.name]),selectedPlan.id)}${select('Período','cycle',[['monthly','Mensal'],['annual','Anual']],cycle)}</div>
      <p class="account-offer" data-planned-price>14 dias de teste · ${cash(cycle === 'annual' ? selectedPlan.year : selectedPlan.month)} / ${cycle === 'annual' ? 'ano' : 'mês'}</p>
      <p class="form-error" role="alert"></p><button type="submit" class="btn btn-primary btn-large">Criar minha barbearia</button>
    </form>
    <div class="account-links"><a class="text-link back-home" href="/">${icon('left',15)} Voltar ao início</a><button class="text-link back-home" type="button" data-signout>Sair</button></div>
  </div></main>`;
}

function confirmationPage() {
  const hasToken = /^[a-f0-9]{64}$/.test(url.hash.slice(1));
  return `<main class="account-layout"><div class="account-image" aria-hidden="true"></div><div class="account-card">
    ${brand()}<h1>Confirme seu e-mail.</h1>
    ${hasToken ? `<p>Defina uma senha de pelo menos 12 caracteres para ativar sua conta.</p>
      <form method="post" id="auth-form" data-auth="confirm-email">
        ${field('Senha','password','password','','required autocomplete="new-password" minlength="12" maxlength="128"')}
        <p class="form-error" role="alert"></p><button type="submit" class="btn btn-primary btn-large">Confirmar e continuar</button>
      </form>` : '<p>Abra o link recebido por e-mail ou solicite um novo.</p>'}
    <a class="text-link back-home" href="/cadastro">Solicitar outro link</a>
  </div></main>`;
}

async function boot() {
  if (view === '/') {
    root.innerHTML = landing(demoOnly);
    await import('./home.js');
    return;
  }
  if (view === '/confirmar-alteracao') {
    history.replaceState(null,'',view);
    root.innerHTML = `<main class="account-layout"><div class="account-card">${brand()}<h1>Confirmar novo e-mail</h1>
      <form method="post" id="auth-form" data-auth="confirm-change"><p class="form-error" role="alert"></p>
      <button class="btn btn-primary">Confirmar endereço e entrar novamente</button></form></div></main>`;
  } else if (view === '/recuperar-senha') {
    const reset = /^[a-f0-9]{64}$/.test(url.hash.slice(1));
    if (reset) history.replaceState(null,'',view);
    root.innerHTML = `<main class="account-layout"><div class="account-card">${brand()}<h1>Recuperar senha</h1>
      <form id="auth-form" method="post" data-auth="${reset ? 'reset' : 'forgot'}">
      ${reset ? field('Nova senha','password','password','','required minlength="12" maxlength="128" autocomplete="new-password"')
        : field('E-mail cadastrado','email','email','','required autocomplete="email" maxlength="254"')}
      <p class="form-error" role="alert"></p><button class="btn btn-primary">${reset ? 'Salvar nova senha' : 'Enviar link'}</button>
      </form><a class="text-link" href="/painel">Voltar ao login</a></div></main>`;
  } else if (view === '/confirmar-email') {
    root.innerHTML = confirmationPage();
  } else if (demo) {
    data = demoData();
    if (view === '/demo') renderDashboard(true);
    else renderPublicPage(bookingPage(data,true,demoOnly));
  } else if (view === '/painel' || view === '/cadastro') {
    if (inDashboard) root.innerHTML = `<main class="dashboard-state dashboard-loading"><div class="panel-card">${loadingStatus('Carregando painel…')}</div></main>`;
    session = await api('session');
    if (session.authenticated) {
      await loadDashboard();
      if (data.shop && view === '/cadastro') {
        location.replace('/painel');
        return;
      }
      if (!data.shop && view === '/painel') {
        location.replace('/cadastro' + url.search);
        return;
      }
    }
    if (data?.shop) renderDashboard(true);
    else root.innerHTML = account();
  } else if (/^\/b\/[a-z0-9-]+$/.test(view)) {
    data = await api('public/' + view.slice(3));
    document.title = 'Agendamento · ' + data.shop.name;
    renderPublicPage(bookingPage(data,false));
  } else {
    root.innerHTML = errorScreen('Página não encontrada','Confira o endereço e tente novamente.');
  }
  const slots = root.querySelector('[data-slots]');
  if (slots) void updateSlots(slots,data,demo);
}

window.addEventListener('hashchange',() => {
  if (['/recuperar-senha','/confirmar-email','/confirmar-alteracao'].includes(view)) {
    url = new URL(location.href);
    void startPage();
  }
});

async function startPage() {
  try {
    await boot();
  } catch (error) {
    root.innerHTML = inDashboard
      ? dashboardError(state.tab,'Não foi possível carregar os dados do painel.')
      : errorScreen('Não foi possível abrir a página.',error.message,true);
  }
}

function simulateBooking(body) {
  const start = Number(body.start);
  if (!body.name.trim() || body.phone.replace(/\D/g,'').length < 10) throw new Error('Informe seu nome e um telefone com DDD.');
  if (!localSlots(data,body.barber,body.service,body.day).includes(start)) throw new ApiError('Escolha outro horário disponível.',409);
  const barber = data.team.find(x=>x.id===body.barber);
  const service = data.services.find(x=>x.id===body.service);
  const record = {...body,start,id:crypto.randomUUID(),end:start+service.duration,price:service.price,commission:Math.round(service.price*barber.commission/100),status:'scheduled'};
  data.bookings.push(record);
  return { ...record, barber:barber.name, service:service.name };
}

function simulateChange(endpoint, body) {
  const [area, action] = endpoint.split('/');
  if (area === 'booking' && action === 'save') return simulateBooking(body);
  if (area === 'booking') {
    data.bookings.find(x=>x.id===body.id).status = body.status;
  } else if (area === 'team' || area === 'service') {
    const rows = area === 'team' ? data.team : data.services;
    const row = rows.find(x=>x.id===body.id);
    if (action === 'reactivate' && !row) throw new ApiError('Profissional não encontrado.',404);
    const addsActiveBarber = area === 'team' && (!row || (action === 'reactivate' && !row.active));
    if (addsActiveBarber && rows.filter(x=>x.active).length >= 5) throw new ApiError('O plano selecionado atingiu o limite de profissionais.',409);
    if (action === 'archive' && row) {
      if (area === 'team' && rows.filter(x=>x.active).length < 2) throw new Error('Mantenha pelo menos um profissional ativo.');
      row.active = 0;
    } else if (action === 'reactivate') {
      row.active = 1;
    } else if (row) Object.assign(row,body);
    else {
      rows.push({...body,id:crypto.randomUUID(),active:1});
    }
  } else if (area === 'finance') data.ledger.push({...body,id:crypto.randomUUID()});
  else if (area === 'settings') Object.assign(data.shop,body);
  else if (action === 'delete') data.photos = data.photos.filter(x=>x.id!==body.id);
  else if (action === 'upload') {
    const file = body.get('photo');
    if (!file.size || file.size > 4000000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Use uma imagem JPG, PNG ou WebP de até 4 MB.');
    data.photos.unshift({id:crypto.randomUUID(),title:body.get('title'),src:URL.createObjectURL(file)});
  }
}

async function change(endpoint, body) {
  if (demo) {
    if (endpoint === 'finance/save') await new Promise(resolve=>setTimeout(resolve,650));
    simulateChange(endpoint,body);
  } else {
    await api(endpoint,body);
  }
}

function confirm(title, text, endpoint, values, success, button, actionIcon) {
  const form = modal(title,`<form id="dialog-form" data-kind="confirm"><p>${text}</p><p class="form-error" role="alert"></p></form>`,button,{actionIcon}).querySelector('form');
  form.confirmation = { endpoint, values, success };
}

document.addEventListener('click', async (event) => {
  const target = event.target.closest('button,a');
  if (!target) return;
  const { dataset } = target;
  if ('sendSms' in dataset) {
    const form = target.form;
    const phone = form.elements.phone;
    if (!phone.reportValidity()) return;
    const restore = pendingButton(target,'Enviando.');
    try {
      await api('public/' + data.shop.slug + '/sms',{phone:phone.value});
      form.querySelector('[data-sms-status]').textContent = 'Código enviado. Confira seu telefone.';
      form.elements.code.focus();
    } catch (error) { form.querySelector('[data-sms-status]').textContent = error.message; }
    finally { restore(); }
    return;
  }
  if ('retryDashboard' in dataset) {
    await startPage();
    root.querySelector('.workspace-title h1, #dashboard-error-title, #auth-form input')?.focus({preventScroll:true});
    return;
  }
  if ('retrySlots' in dataset) {
    const form = target.closest('form');
    form.elements.day.focus({preventScroll:true});
    void updateSlots(form,data,demo);
    return;
  }
  if (dataset.clientPage) {
    state.clientPage = Math.max(1,state.clientPage + Number(dataset.clientPage));
    await updateDashboard();
    return;
  }
  if ('dismissSuccess' in dataset) {
    target.closest('.workspace-success').remove();
    root.querySelector('.workspace-title h1').focus({preventScroll:true});
    return;
  }
  if ('close' in dataset) dialog.close();
  if ('signout' in dataset || 'signoutAll' in dataset) {
    const restore = pendingButton(target,inDashboard ? 'Saindo…' : undefined);
    try {
      await api('signoutAll' in dataset ? 'auth/logout-all' : 'auth/logout',{});
      location.assign('/');
    } catch (error) {
      toast(error.message,'error');
      restore();
    }
  }
  if ('dashMenu' in dataset) {
    const workspace = target.closest('.workspace');
    const open = workspace.classList.toggle('nav-open');
    const trigger = workspace.querySelector('.dashboard-menu');
    trigger.setAttribute('aria-expanded',String(open));
    trigger.setAttribute('aria-label',open ? 'Fechar menu' : 'Abrir menu');
    const focusTarget = open ? workspace.querySelector('.workspace-sidebar [aria-current="page"]') : trigger;
    focusTarget.focus({preventScroll:true});
  }
  if (dataset.tab && tabExists(dataset.tab)) {
    state.tab = dataset.tab;
    if (dataset.date) {
      state.day = dataset.date;
      state.barber = '';
    }
    const next = new URL(location.href);
    state.tab === 'inicio' ? next.searchParams.delete('aba') : next.searchParams.set('aba',state.tab);
    history.replaceState(null,'',next);
    await updateDashboard();
    window.scrollTo({top:0,behavior:'instant'});
    root.querySelector('.workspace-main h1')?.focus({preventScroll:true});
  }
  if (!dataset.tab && (dataset.date || dataset.dateStep)) {
    state.day = dataset.date || stepDay(state.day,Number(dataset.dateStep));
    await updateDashboard();
  }
  if ('copyLink' in dataset) {
    const link = new URL(publicPath(data.shop.slug),location.origin).href;
    const restore = pendingButton(target,'Copiando…');
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copiado.');
    } catch {
      modal('Link de agendamento',field('Copie o endereço','url','url',link,'readonly')).querySelector('input').select();
    } finally {
      restore();
    }
  }
  if (dataset.edit) {
    const item = dataset.id && (dataset.edit === 'team' ? data.team : data.services).find(x=>x.id===dataset.id);
    const {title,form,label,submitDisabled} = editForm(dataset.edit,data,item,state.tab === 'inicio' ? today() : state.day);
    const editor = modal(title,form,label,{submitDisabled});
    const booking = editor.querySelector('[data-slots]');
    if (booking) {
      initBookingSelectFeedback(booking);
      void updateSlots(booking,data,demo);
    }
    const finance = editor.querySelector('form[data-kind="finance"]');
    if (finance) {
      const financeType = finance.elements.kind;
      initSelectClickFeedback(financeType);
      initSelectOptionKeyboardFeedback(financeType);
      initSelectOutsideClickFeedback(financeType);
      initDialogButtonPressFeedback(editor.querySelector('.dialog-submit'),{touch:true});
      initDialogButtonPressFeedback(editor.querySelector('.dialog-actions button[data-close]'));
      syncFinanceSubmit(finance);
      finance.addEventListener('input',()=>syncFinanceSubmit(finance));
      finance.addEventListener('change',()=>syncFinanceSubmit(finance));
      const feedback = finance.querySelector('.form-error');
      finance.addEventListener('invalid',event=>{
        event.preventDefault();
        const field = event.target;
        if (field !== finance.querySelector(':invalid')) return;
        const label = field.labels?.[0]?.querySelector('span')?.textContent;
        const message = label ? `Revise o campo ${label}.` : 'Revise os dados do lançamento.';
        renderNotification(feedback,message,'warning',field.validationMessage);
        field.focus();
      },true);
    }
    const panelDate = editor.querySelector('[data-panel-date]');
    if (panelDate) initPanelCalendar(panelDate);
  }
  if (dataset.confirmBooking) confirm('Concluir atendimento','O valor do serviço entrará no financeiro e a comissão será contabilizada.','booking/status',{id:dataset.confirmBooking,status:'completed'},'Atendimento concluído.','Concluir');
  if (dataset.cancelBooking) confirm('Cancelar agendamento','Este horário voltará a ficar disponível para novas reservas.','booking/status',{id:dataset.cancelBooking,status:'cancelled'},'Agendamento cancelado.','Cancelar agendamento','close');
  if (dataset.archive) confirm('Arquivar cadastro','O cadastro deixa de aparecer em novos agendamentos. O histórico fica disponível no painel.',dataset.archive+'/archive',{id:dataset.id},'Cadastro arquivado.','Arquivar','archive');
  if (dataset.reactivateTeam) confirm('Reativar profissional','O profissional voltará a receber agendamentos pela página pública.','team/reactivate',{id:dataset.reactivateTeam},'Profissional reativado.','Reativar','check');
  if (dataset.removePhoto) confirm('Remover foto','A imagem será removida da página de agendamento.','gallery/delete',{id:dataset.removePhoto},'Foto removida.','Remover foto','trash');
  if ('bookAgain' in dataset) {
    const section = target.closest('#agendar');
    section.innerHTML = bookingForm(data,demoOnly);
    const form = section.querySelector('#public-booking');
    void updateSlots(form,data,demo);
    form.elements.service.focus({preventScroll:true});
  }
});

const agendaFilterSelector = 'select[name="agenda-filter"]';
const canCheckPickerState = CSS.supports('selector(:open)');

function animateAgendaFilterFeedback(event, expectedValue, feedback) {
  if (!canCheckPickerState) return;
  // Let the native picker close and any dashboard update finish first.
  requestAnimationFrame(() => {
    const filter = root.querySelector(agendaFilterSelector);
    if (event.defaultPrevented || filter?.value !== expectedValue || filter.matches(':open')) return;
    if (filter.dataset.filterFeedback === feedback) return;
    filter.dataset.filterFeedback = feedback;
    filter.addEventListener('animationend', () => delete filter.dataset.filterFeedback, {once:true});
  });
}

document.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.pointerType === 'touch' || !canCheckPickerState) return;
  // The picker can close on mouse down, before the click reaches the page.
  const filter = event.target;
  if (filter.matches(`${agendaFilterSelector}:open`)) animateAgendaFilterFeedback(event,filter.value,'dismissed');
}, {capture:true});

document.addEventListener('pointerup', (event) => {
  if (event.button !== 0 || !canCheckPickerState) return;
  const filter = root.querySelector(`${agendaFilterSelector}:open`);
  if (filter && (event.target === filter || !filter.contains(event.target))) animateAgendaFilterFeedback(event,filter.value,'dismissed');
}, {capture:true});

document.addEventListener('keydown', (event) => {
  const filterOption = (event.key === 'Enter' || event.key === 'Escape') && event.target.closest(`${agendaFilterSelector} option:enabled`);
  if (filterOption) {
    if (event.repeat || event.isComposing) return;
    const confirmed = event.key === 'Enter';
    const expectedValue = confirmed ? filterOption.value : filterOption.closest('select').value;
    animateAgendaFilterFeedback(event,expectedValue,confirmed ? 'confirmed' : 'dismissed');
    return;
  }
  if (event.key === 'Escape' && !dialog.open) root.querySelector('.workspace.nav-open .dashboard-menu')?.click();
});

document.addEventListener('input', (event) => {
  const element = event.target;
  const signup = element.closest('#signup-form');
  if (signup && element.name === 'name' && !signup.elements.slug.dataset.edited) signup.elements.slug.value = formatSlug(element.value);
  if (signup && element.name === 'slug') {
    element.dataset.edited = 'true';
    element.value = element.value.toLowerCase().replace(/[^a-z0-9-]/g,'');
  }
  if (signup) signup.querySelector('[data-slug-preview]').textContent = signup.elements.slug.value || 'minha-barbearia';
  if (element.matches('[data-search-client]')) {
    const query = element.value.trim().toLowerCase();
    if (!demo) {
      state.search = element.value;
      state.clientPage = 1;
      clearTimeout(clientSearchTimer);
      clientSearchTimer = setTimeout(async () => {
        if (state.tab !== 'clientes') return;
        const focus = document.activeElement === element;
        await updateDashboard();
        if (focus) root.querySelector('[data-search-client]')?.focus();
      },300);
      return;
    }
    element.closest('.search-field').toggleAttribute('data-filter-active',Boolean(query));
    const clients = [...document.querySelectorAll('[data-client]')];
    clients.forEach(row => { row.hidden = !row.dataset.client.includes(query); });
    const message = document.querySelector('.no-matches');
    if (message) message.hidden = clients.some(row=>!row.hidden);
  }
});

document.addEventListener('change', (event) => {
  const element = event.target;
  if (element.name === 'agenda-filter') {
    state.barber = element.value;
    element.toggleAttribute('data-filter-active',Boolean(state.barber));
    renderAgendaSchedule();
    return;
  }
  if (element.name === 'finance-month' && element.value) {
    state.month = element.value;
    element.toggleAttribute('data-filter-active',state.month !== today().slice(0,7));
    void updateDashboard();
    return;
  }
  const form = element.closest('form');
  if (form?.dataset.kind === 'booking' && ['barber','service','day','start'].includes(element.name)) {
    form.querySelector('.form-error .notification-warning')?.remove();
    if (element.name === 'start') syncBookingSubmit(form);
  }
  if (form?.matches('[data-slots]') && ['barber','service','day'].includes(element.name)) void updateSlots(form,data,demo);
  if (form?.id === 'signup-form' && ['plan','cycle'].includes(element.name)) {
    const plan = plans.find(x=>x.id === form.elements.plan.value);
    const annual = form.elements.cycle.value === 'annual';
    form.querySelector('[data-planned-price]').textContent = '14 dias de teste · ' + cash(annual ? plan.year : plan.month) + ' / ' + (annual ? 'ano' : 'mês');
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  event.preventDefault();
  const body = Object.fromEntries(new FormData(form));
  const missingSlot = form.matches('[data-slots]') && !body.start;
  if (missingSlot && inDashboard && form.querySelector('[data-slot-loading]:not([hidden]), [data-slot-feedback]:not([hidden]), .form-error .notification-warning')) return;
  const info = form.querySelector('.form-error');
  const saveStatus = form.querySelector('[data-finance-saving]');
  const submittedTab = state.tab;
  const pendingLabel = form.dataset.kind === 'photo' ? 'Publicando…' : form.dataset.kind === 'confirm' ? 'Processando…' : 'Salvando…';
  const restore = pendingButton(event.submitter,inDashboard ? pendingLabel : undefined);
  if (info) info.textContent = '';
  root.querySelector('.workspace-success')?.remove();
  try {
    if (missingSlot) throw new Error('Selecione um horário disponível.');
    if (form.dataset.stripeAction) {
      const checkout = await api('billing/' + form.dataset.stripeAction,{});
      location.assign(checkout.url);
      return;
    }
    if (form.id === 'password-form') {
      await api('auth/change-password',body);
      location.replace('/painel');
      return;
    }
    if (form.id === 'auth-form') {
      const action = form.dataset.auth;
      if (action === 'confirm-change') {
        await api('auth/confirm-change',{token:url.hash.slice(1)});
        location.replace('/painel');
        return;
      }
      if (action === 'forgot') {
        const result = await api('auth/forgot',body);
        renderNotification(info,result.message,'success');
        return;
      }
      if (action === 'reset') {
        await api('auth/reset',{token:url.hash.slice(1),password:body.password});
        location.replace('/painel');
        return;
      }
      if (action === 'register') {
        const result = await api('auth/register',{ email:body.email, plan:url.searchParams.get('plano'), cycle:url.searchParams.get('ciclo') });
        renderNotification(info,result.message,'success');
        return;
      }
      if (action === 'confirm-email') {
        const { plan, cycle } = await api('auth/confirm-email',{ token:url.hash.slice(1), password:body.password });
        location.replace('/cadastro?' + new URLSearchParams({ plano:plan, ciclo:cycle }));
        return;
      }
      await api('auth/login',body);
      location.reload();
      return;
    }
    if (form.id === 'signup-form') {
      await api('shop',body);
      location.assign('/painel');
      return;
    }
    if (form.id === 'public-booking') {
      const result = demo ? simulateBooking(body) : await api('public/' + data.shop.slug + '/book',body);
      const section = form.closest('#agendar');
      section.innerHTML = bookingConfirmation(result,demo);
      section.querySelector('h2').focus({preventScroll:true});
      return;
    }
    let message, detail;
    if (form.id === 'settings-form') {
      const {name,phone,address,description,fullName,cpf} = body;
      const opens = body.opens === undefined ? undefined : mins(body.opens);
      const closes = body.closes === undefined ? undefined : mins(body.closes);
      if (opens + 15 > closes) throw new Error('O fechamento deve ser pelo menos 15 minutos após a abertura.');
      await change('settings',{name,phone,address,description,opens,closes,fullName,cpf});
      message = 'Configurações salvas.';
    } else {
      const type = form.dataset.kind;
      if (type === 'confirm') {
        const {endpoint,values,success} = form.confirmation;
        await change(endpoint,values);
        message = success;
      } else if (type === 'photo') {
        await change('gallery/upload',new FormData(form));
        message = 'Foto publicada.';
      } else {
        if (type === 'service') {
          body.duration = Number(body.duration);
          body.price = Math.round(Number(body.price)*100);
        }
        if (type === 'finance') {
          if (!body.title?.trim()) throw new Error('Preencha a descrição.');
          body.amount = Math.round(Number(body.amount)*100);
          renderNotification(saveStatus,'Registrando lançamento…','info');
        }
        if (type === 'team') body.commission = Number(body.commission);
        await change(type+'/save',body);
        if (type === 'booking') {
          if (state.tab === 'agenda') state.day = body.day;
          detail = `${displayDate(body.day,{day:'numeric',month:'long'})} às ${time(Number(body.start))}`;
        }
        message = savedMessages[type];
      }
    }
    try {
      if (!demo) await loadDashboard();
      if (dialog.contains(form)) dialog.close();
      renderDashboard();
      if (submittedTab === state.tab) {
        const heading = root.querySelector('.workspace-title');
        heading.insertAdjacentHTML('afterend',`<div class="workspace-success"${form.dataset.kind === 'finance' ? ' data-finance-success' : ''}>
          <div id="workspace-success-message" role="group" aria-labelledby="workspace-success-copy" tabindex="-1"></div>
          <button class="btn" type="button" data-dismiss-success aria-label="Dispensar confirmação">${icon('close',16)}</button>
        </div>`);
        const feedback = root.querySelector('#workspace-success-message');
        renderNotification(feedback,message,'success',detail);
        feedback.querySelector('.notification-copy').id = 'workspace-success-copy';
        if (!dialog.open) feedback.focus();
      } else {
        toast(message);
      }
    } catch {
      if (dialog.open) dialog.close();
      root.innerHTML = dashboardError(state.tab,'A alteração foi salva. Tente carregar o painel para ver os dados atualizados.');
      root.querySelector('#dashboard-error-title').focus({preventScroll:true});
    }
  } catch (error) {
    const conflict = error.status === 409;
    const bookingConflict = conflict && form.dataset.kind === 'booking';
    if (info && inDashboard) {
      if (bookingConflict) renderNotification(info,'Conflito de horário','warning',error.message);
      else renderNotification(info,error.message,conflict && form.dataset.kind !== 'finance' ? 'warning' : 'error');
    } else if (info) info.textContent = error.message;
    else toast(error.message,conflict && inDashboard ? 'warning' : 'error');
    if (form.matches('[data-slots]') && body.start) {
      if (bookingConflict && ['barber','service','day','start'].every(name => form.elements[name].value === body[name])) {
        form.elements.start.value = '';
      }
      void updateSlots(form,data,demo);
    }
  } finally {
    saveStatus?.replaceChildren();
    restore();
    syncBookingSubmit(form);
    syncFinanceSubmit(form);
  }
});

void startPage();
