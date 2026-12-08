import { cash, displayDate, empty, field, html, icon, initials, loadingStatus, notification, publicPath, responsibleInputs, select, time, today } from './ui.js';
import { bookingFields, stepDay } from './booking.js';
import { panelDateField, panelMonthField } from './panel-calendar.js';
import { plans } from './marketing.js';

const operationTabs = [
  ['inicio','grid','Visão geral'],['agenda','calendar','Agenda'],['equipe','users','Equipe'],
  ['financeiro','wallet','Caixa']
];
const otherTabs = [
  ['servicos','scissors','Serviços'],['clientes','user','Clientes'],
  ['galeria','image','Galeria'],['configuracoes','settings','Configurações']
];
const statusLabels = {
  scheduled:'Agendado', completed:'Concluído', cancelled:'Cancelado',
  active:'Ativo', archived:'Arquivado', income:'Entrada', expense:'Despesa'
};
function status(value) {
  if (!Object.hasOwn(statusLabels,value)) return '<span class="status">—</span>';
  return `<span class="status ${value}"><i aria-hidden="true"></i>${statusLabels[value]}</span>`;
}
const action = (label, target, symbol = 'plus', classes = 'btn-primary') => `<button class="btn ${classes}" type="button" data-edit="${target}">${icon(symbol,17)} ${label}</button>`;
const sum = (rows, key) => rows.reduce((total,row) => total + row[key], 0);
const person = (data, id) => data.team.find(x => x.id === id)?.name ?? 'Profissional';
const service = (data, id) => data.services.find(x => x.id === id)?.name ?? 'Serviço';

function finances(data, month) {
  const completed = data.bookings.filter(x => x.status === 'completed' && x.day.startsWith(month));
  const items = data.ledger.filter(x => x.day.startsWith(month));
  const income = sum(completed,'price') + sum(items.filter(x => x.kind === 'income'),'amount');
  const expense = sum(items.filter(x => x.kind === 'expense'),'amount');
  const commission = sum(completed,'commission');
  return { income, expense, commission, net:income-expense-commission, completed, items };
}

function heading(title, description, button = '') {
  return `<div class="workspace-title"><div><h1 tabindex="-1">${title}</h1><p>${description}</p></div>${button}</div>`;
}

function metrics(items) {
  return `<div class="metric-grid">${items.map(([symbol,label,value,detail]) => `<article class="panel-card metric"><div><span>${label}</span><span class="module-icon">${icon(symbol,17)}</span></div><strong>${value}</strong><small>${detail}</small></article>`).join('')}</div>`;
}

function bookingActions(booking, includeCancel = true) {
  if (booking.status !== 'scheduled') return '';
  return `<div class="row-actions"><button class="icon-btn" type="button" title="Concluir atendimento" aria-label="Concluir atendimento de ${html(booking.name)}" data-confirm-booking="${html(booking.id)}">${icon('check',17)}</button>
    ${includeCancel ? `<button class="icon-btn" type="button" title="Cancelar agendamento" aria-label="Cancelar agendamento de ${html(booking.name)}" data-cancel-booking="${html(booking.id)}">${icon('close',17)}</button>` : ''}</div>`;
}

function bookingTable(data, bookings) {
  if (!bookings.length) return empty('calendar','Nenhum agendamento','Sem reservas neste período.');
  return `<div class="table-wrap"><table><thead><tr><th>Horário</th><th>Cliente</th><th>Serviço</th><th>Profissional</th><th>Status</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>${bookings.map(x => `<tr><td class="time-cell">${time(x.start)}</td><td><div class="table-person"><span class="avatar">${html(initials(x.name))}</span><strong>${html(x.name)}</strong></div></td><td>${html(service(data,x.service))}</td><td>${html(person(data,x.barber))}</td><td>${status(x.status)}</td><td>${bookingActions(x)}</td></tr>`).join('')}</tbody></table></div>`;
}

function revenueChart(data, day) {
  const values = Array.from({length:7},(_,i) => {
    const d = stepDay(day,i-6);
    return [d, sum(data.bookings.filter(x => x.status === 'completed' && x.day === d),'price') + sum(data.ledger.filter(x => x.kind === 'income' && x.day === d),'amount')];
  });
  const max = Math.max(...values.map(([,value]) => value),100);
  return `<section class="panel-card chart-card"><div class="panel-card-heading"><h2>Entradas em 7 dias</h2><span class="module-icon">${icon('trend',18)}</span></div>
    <div class="chart" role="group" aria-label="Entradas por dia">${values.map(([date,value]) => `<div class="chart-col" title="${displayDate(date)} · ${cash(value)}"><span class="sr-only">${displayDate(date)} · ${cash(value)}</span><div class="chart-track" aria-hidden="true"><span style="height:${Math.round(value/max*100)}%"></span></div><small aria-hidden="true">${displayDate(date, {weekday:'short'}).replace('.','')}</small></div>`).join('')}</div>
  </section>`;
}

function overview(data) {
  const day = today();
  const hasCash = data.shop.plan !== 'starter';
  const flow = hasCash ? finances(data,day.slice(0,7)) : null;
  const team = data.team.filter(x=>x.active);
  const slots = data.bookings.filter(x=>x.day === day && x.status !== 'cancelled').sort((a,b)=>a.start-b.start);
  const pending = slots.filter(x=>x.status === 'scheduled');
  const visible = [...pending, ...slots.filter(x=>x.status === 'completed')].slice(0,6).sort((a,b)=>a.start-b.start);
  const shortcuts = [
    ['agenda','calendar','Agenda',slots.length,slots.length === 1 ? 'agendamento hoje' : 'agendamentos hoje'],
    ['equipe','users','Equipe',team.length,team.length === 1 ? 'profissional ativo' : 'profissionais ativos'],
    ['financeiro','wallet','Caixa',flow ? cash(flow.net) : null,flow ? 'saldo do mês' : 'Plano Profissional']
  ];

  return heading('Visão geral', displayDate(day,{weekday:'long',day:'numeric',month:'long'}),action('Novo agendamento','booking')) +
    `<div class="overview-shortcuts">${shortcuts.map(([tab,symbol,label,value,detail]) => `<button type="button" class="panel-card shortcut-card shortcut-${tab}" data-tab="${tab}" ${tab === 'agenda' ? `data-date="${day}"` : ''}>
      <span class="shortcut-label"><span class="module-icon">${icon(symbol,19)}</span>${label}</span><strong${value === null ? '' : ' class="shortcut-value"'}>${value ?? '—'}</strong><small>${detail}</small>
    </button>`).join('')}</div>
    <div class="overview-grid">
      <div class="overview-column">
        <section class="panel-card today-panel" aria-labelledby="today-heading">
          <div class="panel-card-heading"><div><h2 id="today-heading">Agenda de hoje</h2><p>${pending.length ? `${pending.length} a atender` : 'Sem atendimentos pendentes'}</p></div><button type="button" class="btn btn-outline" data-tab="agenda" data-date="${day}">Ver agenda</button></div>
          ${visible.length ? `<ul class="today-list">${visible.map(x=>`<li><time class="today-time">${time(x.start)}</time><div class="today-client"><strong>${html(x.name)}</strong><small>${html(service(data,x.service))} · ${html(person(data,x.barber))}</small></div><div class="today-state">${status(x.status)}${bookingActions(x,false)}</div></li>`).join('')}</ul>` : empty('calendar','Agenda livre hoje','Adicione um horário em Novo agendamento.')}
        </section>
        ${hasCash ? revenueChart(data,day) : ''}
      </div>
      <div class="overview-column">
        <section class="panel-card overview-team">
          <div class="panel-card-heading"><h2>Equipe ativa</h2><button type="button" class="btn btn-outline" data-tab="equipe">Ver equipe</button></div>
          ${team.length ? `<ul class="overview-people">${team.slice(0,3).map(x=>`<li><span class="avatar" aria-hidden="true">${html(initials(x.name))}</span><div><strong>${html(x.name)}</strong><small>${html(x.title)}</small></div></li>`).join('')}</ul>` : empty('users','Nenhum profissional ativo','Cadastre um profissional na tela de Equipe.')}
        </section>
        ${flow ? `<section class="panel-card overview-cash"><div class="panel-card-heading"><h2>Caixa do mês</h2><button type="button" class="btn btn-outline" data-tab="financeiro">Ver caixa</button></div>
          <dl class="cash-ledger"><div><dt>Entradas</dt><dd>${cash(flow.income)}</dd></div><div><dt>Despesas</dt><dd>${cash(flow.expense)}</dd></div><div><dt>Comissões</dt><dd>${cash(flow.commission)}</dd></div></dl>
        </section>` : ''}
      </div>
    </div>`;
}

export function agendaSchedule(data, state) {
  const day = state.day;
  const filtered = data.bookings.filter(x => x.day === day && (!state.barber || state.barber === x.barber)).sort((a,b) => a.start-b.start);
  const base = new Date(day + 'T12:00:00Z').getUTCDay();
  const monday = stepDay(day,-((base+6)%7));
  return `<div class="week-strip">${Array.from({length:7},(_,i) => {
      const value = stepDay(monday,i);
      const count = data.bookings.filter(x=>x.day===value && x.status !== 'cancelled' && (!state.barber || state.barber === x.barber)).length;
      return `<button type="button" data-date="${value}" class="${value === day ? 'selected' : ''}" aria-pressed="${value === day}"><small>${displayDate(value,{weekday:'short'}).replace('.','')}</small><strong>${value.slice(-2)}</strong><span>${count ? count + ' agend.' : '—'}</span></button>`;
    }).join('')}</div><div class="panel-card-heading agenda-heading"><h2>${displayDate(day,{weekday:'long',day:'numeric',month:'long'})}</h2><span>${filtered.length} ${filtered.length === 1 ? 'atendimento' : 'atendimentos'}</span></div>${bookingTable(data,filtered)}`;
}

function agenda(data, state) {
  const barberFilter = select('Profissional','agenda-filter',[['','Todos os profissionais'],...data.team.map(x=>[x.id,x.name])],state.barber,state.barber ? 'data-filter-active' : '');
  return heading('Agenda','Horários e atendimentos da equipe.',action('Novo agendamento','booking','plus','btn-outline')) +
    `<section class="panel-card table-card agenda-panel"><div class="agenda-toolbar panel-selects"><div class="agenda-date"><button class="icon-btn" data-date-step="-7" aria-label="Semana anterior">${icon('left')}</button><strong data-agenda-month>${displayDate(state.day,{month:'long',year:'numeric'})}</strong><button class="icon-btn" data-date-step="7" aria-label="Próxima semana">${icon('right')}</button><button class="btn btn-outline" data-date="${today()}">Hoje</button></div>${barberFilter}</div>
    <div data-agenda-schedule>${agendaSchedule(data,state)}</div></section>`;
}

function records(data, type) {
  const team = type === 'team';
  const rows = team ? data.team : data.services;
  const plan = plans.find(x => x.id === data.shop.plan)?.name ?? 'Profissional';
  const canReactivate = team && data.shop.plan !== 'starter';
  const add = action(team ? 'Adicionar profissional' : 'Adicionar serviço', type, 'plus', 'btn-outline');
  return heading(team ? 'Equipe' : 'Serviços', team ? `Profissionais e comissões · ${plan}` : 'Preços e duração dos serviços.', add) +
    `<section class="panel-card table-card records-panel">${rows.length ? `<div class="table-wrap"><table>
      <thead><tr><th>${team ? 'Profissional' : 'Serviço'}</th><th>${team ? 'Função' : 'Duração'}</th><th>${team ? 'Comissão' : 'Preço'}</th><th>Situação</th><th><span class="sr-only">Ações</span></th></tr></thead>
      <tbody>${rows.map(x=>`<tr><td><div class="table-person"><span class="avatar">${team ? html(initials(x.name)) : icon('scissors',15)}</span><strong>${html(x.name)}</strong></div></td>
        <td>${team ? html(x.title) : x.duration + ' min'}</td><td class="${team ? 'commission-cell' : 'price-cell'}">${team ? x.commission + '%' : cash(x.price)}</td>
        <td>${status(x.active ? 'active' : 'archived')}</td><td><div class="row-actions">
        <button class="icon-btn" title="Editar" aria-label="Editar ${html(x.name)}" data-edit="${type}" data-id="${html(x.id)}">${icon('edit',16)}</button>
        ${x.active ? `<button class="icon-btn" title="Arquivar" aria-label="Arquivar ${html(x.name)}" data-archive="${type}" data-id="${html(x.id)}">${icon('trash',16)}</button>`
          : canReactivate ? `<button class="btn btn-outline" type="button" data-reactivate-team="${html(x.id)}" aria-label="Reativar ${html(x.name)}">${icon('check',16)} Reativar</button>` : ''}
        </div></td></tr>`).join('')}</tbody>
      </table></div>` : empty(team ? 'users' : 'scissors',team ? 'Nenhum profissional cadastrado' : 'Nenhum serviço cadastrado',team ? 'Adicione um profissional para começar.' : 'Adicione um serviço para receber reservas.')}</section>`;
}

function clients(data,state) {
  const group = new Map();
  [...data.bookings].sort((a,b)=>b.day.localeCompare(a.day) || b.start-a.start).forEach(x => {
    const id = x.phone || x.name.toLowerCase();
    if (!group.has(id)) group.set(id,{...x,count:0,spent:0});
    if (x.status === 'completed') {
      const item = group.get(id);
      item.count++;
      item.spent += x.price;
    }
  });
  if (data.clients) for (const row of data.clients) group.set(row.phone || row.name.toLowerCase(),row);
  const pages = data.clients ? `<nav aria-label="Páginas de clientes"><button class="btn btn-outline" data-client-page="-1" ${state.clientPage <= 1 ? 'disabled' : ''}>Anterior</button>
    <span>Página ${state.clientPage}</span><button class="btn btn-outline" data-client-page="1" ${data.nextPage ? '' : 'disabled'}>Próxima</button></nav>` : '';
  return heading('Clientes','Acompanhe os contatos e o histórico de atendimento.') + `<section class="panel-card table-card records-panel"><div class="panel-card-heading"><h2>${group.size} cliente(s)</h2><label class="search-field">${icon('search',17)}<input type="search" value="${html(state.search)}" data-search-client placeholder="Buscar cliente" aria-label="Buscar cliente"></label></div>${
    group.size ? `<div class="table-wrap"><table><thead><tr><th>Cliente</th><th>Telefone</th><th>Agendamento mais recente</th><th>Concluídos</th><th>Total em serviços</th></tr></thead><tbody>${[...group.values()].map(x=>`<tr data-client="${html(x.name.toLowerCase()+' '+x.phone)}"><td><div class="table-person"><span class="avatar">${html(initials(x.name))}</span><strong>${html(x.name)}</strong></div></td><td>${x.phone ? `<a class="text-link" href="tel:${html(x.phone)}">${html(x.phone)}</a>` : '—'}</td><td>${displayDate(x.day)}</td><td>${x.count}</td><td class="price-cell">${cash(x.spent)}</td></tr>`).join('')}</tbody></table></div><div class="no-matches" hidden>${empty('search','Nenhum cliente encontrado','Confira o nome ou telefone.')}</div>` : empty('users','Nenhum cliente ainda','Os clientes são cadastrados a partir dos agendamentos.')
  }${pages}</section>`;
}

export function financePeriod(data, month) {
  const total = finances(data,month);
  const rows = [...total.items, ...total.completed.map(x=>({ ...x, title:service(data,x.service) + ' · ' + x.name, amount:x.price, kind:'income' }))].sort((a,b)=>b.day.localeCompare(a.day));
  return {
    summary: metrics([['wallet','Entradas',cash(total.income),'Atendimentos e lançamentos'],['wallet','Despesas',cash(total.expense),'Saídas registradas'],['users','Comissões',cash(total.commission),'Atendimentos concluídos'],['trend','Saldo',cash(total.net),'Entradas menos despesas e comissões']]),
    ledger: rows.length ? `<div class="table-wrap"><table><thead><tr><th>Descrição</th><th>Data</th><th>Tipo</th><th>Valor</th></tr></thead><tbody>${rows.map(x=>`<tr><td><strong>${html(x.title)}</strong></td><td>${displayDate(x.day)}</td><td>${status(x.kind)}</td><td>${cash(x.amount)}</td></tr>`).join('')}</tbody></table></div>` : empty('wallet','Nenhum lançamento neste mês','Adicione um lançamento ou conclua um atendimento para registrar uma entrada.'),
    commissions: data.team.map(x=>{
      const jobs = total.completed.filter(y=>x.id === y.barber);
      return `<tr><td>${html(x.name)}</td><td>${jobs.length}</td><td>${cash(sum(jobs,'commission'))}</td></tr>`;
    }).join('')
  };
}

function finance(data, state) {
  if (data.shop.plan === 'starter') return heading('Caixa','Entradas, despesas e comissões.') +
    `<section class="panel-card plan-notice">${notification('Disponível a partir do plano Profissional.','info')}<a class="btn btn-outline" href="/#planos">Ver planos</a></section>`;
  const period = financePeriod(data,state.month);
  return heading('Caixa','Entradas, despesas e comissões.',action('Novo lançamento','finance')) +
    `<div data-finance-summary>${period.summary}</div>
    <section class="panel-card table-card"><div class="panel-card-heading"><h2>Lançamentos</h2>${panelMonthField(state.month)}</div><div data-finance-ledger>${period.ledger}</div></section>
    <section class="panel-card table-card"><div class="panel-card-heading"><h2>Comissões por profissional</h2></div><div class="table-wrap"><table><thead><tr><th>Profissional</th><th>Atendimentos concluídos</th><th>Comissão acumulada</th></tr></thead><tbody data-finance-commissions>${period.commissions}</tbody></table></div></section>`;
}

function photoManagement(data) {
  return heading('Galeria','As fotos publicadas aparecem na página de agendamento.',action('Publicar foto','photo','upload','btn-outline')) +
    (data.photos.length ? `<div class="photo-grid">${data.photos.map(x=>`<article class="panel-card photo-item"><img src="${html(x.src)}" alt="${html(x.title)}" loading="lazy"><div><strong>${html(x.title)}</strong><button class="icon-btn" title="Remover foto" aria-label="Remover ${html(x.title)}" data-remove-photo="${html(x.id)}">${icon('trash',17)}</button></div></article>`).join('')}</div>` : `<div class="panel-card">${empty('image','Sua galeria começa aqui','Publique fotos de cortes e trabalhos para mostrar aos clientes.')}</div>`);
}

function billingCard({ shop, billing }, confirming = false) {
  const plan = plans.find(p => p.id === shop.plan);
  const annual = shop.cycle === 'annual';
  const remaining = billing?.remaining ?? 14;
  let label = remaining ? 'Período de teste em andamento' : 'Período de teste encerrado';
  let detail = remaining === 1 ? 'Resta 1 dia.' : remaining ? `Restam ${remaining} dias.` : '';
  if (billing?.status === 'active') {
    label = 'Assinatura ativa';
    detail = '';
  } else if (billing?.status === 'past_due' || billing?.status === 'unpaid') {
    label = 'Pagamento pendente';
    detail = 'Atualize a forma de pagamento no portal.';
  } else if (confirming || billing?.status === 'incomplete') {
    label = 'Aguardando confirmação da Stripe';
    detail = 'Atualize a página para consultar o pagamento.';
  }
  const action = billing?.manage ? 'portal' : 'checkout';
  const button = action === 'portal' ? 'Gerenciar assinatura' : 'Escolher forma de pagamento';
  return `<section class="panel-card plan-summary"><h2>Plano ${plan?.name ?? ''}</h2>
    <p>${plan ? cash(annual ? plan.year : plan.month) : ''} / ${annual ? 'ano' : 'mês'}</p>
    ${billing?.email ? `<p>E-mail da conta <strong>${html(billing.email)}</strong></p>` : ''}
    <div class="plan-notice">${notification(label,'info',detail)}
      ${billing?.configured && (billing.manage || !remaining) ? `<form data-stripe-action="${action}">
        ${action === 'checkout' ? '<p class="form-hint">Você escolherá como pagar e confirmará a assinatura na Stripe.</p>' : ''}
        <p class="form-error" role="alert"></p><button type="submit" class="btn btn-primary">${button}</button>
      </form>` : billing?.configured && remaining ? '<p class="form-hint">Você pode assinar ao fim do teste.</p>'
        : billing && !billing.allowed ? '<p class="form-hint">A assinatura está indisponível neste momento.</p>' : ''}
    </div></section>`;
}

function settings(data, { confirming = false, limited = false } = {}) {
  const x = data.shop;
  const profile = limited ? '' : `
      ${field('Nome da barbearia','name','text',x.name,'required maxlength="70"')}${field('Telefone','phone','tel',x.phone,'maxlength="24"')}
      ${field('Endereço','address','text',x.address,'maxlength="150"')}${field('Link da sua página','slug','text',publicPath(x.slug),'readonly')}
      ${field('Abertura','opens','time',time(x.opens))}${field('Fechamento','closes','time',time(x.closes))}
      <label class="field full-width"><span>Descrição</span><textarea name="description" maxlength="280" rows="3">${html(x.description)}</textarea></label>`;
  return heading('Configurações','Gerencie os dados da barbearia e da assinatura.') +
    `<div class="settings-grid"><section class="panel-card"><div class="panel-card-heading"><h2>${limited ? 'Dados do responsável' : 'Perfil da barbearia'}</h2>${icon('settings',20)}</div><form id="settings-form"><div class="form-grid">
      ${profile}
      ${data.responsible ? `${limited ? '' : '<h3 class="full-width">Dados do responsável</h3>'}${responsibleInputs(data.responsible)}<p class="form-hint full-width">Estes dados ficam restritos ao painel e à administração.</p>` : ''}
      </div><p class="form-error" role="alert"></p><button class="btn btn-outline" type="submit">${icon('check',17)} Salvar alterações</button></form></section>
      ${billingCard(data, confirming)}
      ${data.billing?.email ? `<section class="panel-card"><h2>Segurança da conta</h2><form id="password-form">
        ${field('Senha atual','current','password','','required autocomplete="current-password" maxlength="128"')}
        ${field('Nova senha','password','password','','required autocomplete="new-password" minlength="12" maxlength="128"')}
        <p>A troca da senha encerra todas as sessões.</p><p class="form-error" role="alert"></p><button class="btn btn-outline">Alterar senha</button>
        </form><button class="text-link" type="button" data-signout-all>Sair de todos os dispositivos</button></section>` : ''}</div>`;
}

const tabs = [...operationTabs, ...otherTabs];
export const tabExists = (tab) => tabs.some(([id]) => id === tab);

export function dashboardError(tab, detail) {
  const label = tab === 'inicio' ? 'Painel' : tabs.find(([id]) => id === tab)?.[2] ?? 'Painel';
  const unavailable = ['servicos','clientes','configuracoes'].includes(tab) ? 'indisponíveis' : 'indisponível';
  return `<main class="dashboard-state dashboard-error"><section class="panel-card" aria-labelledby="dashboard-error-title">
    <div class="dashboard-error-message" role="alert">
      <span class="dashboard-error-icon">${icon('alert',24)}</span>
      <h1 id="dashboard-error-title" tabindex="-1">${label} ${unavailable}</h1>
      <p>${html(detail)}</p>
    </div>
    <button type="button" class="btn btn-outline" data-retry-dashboard>Tentar novamente</button>
  </section></main>`;
}

function navButtons(tabs, selected, compact = false) {
  return tabs.map(([id,symbol,label])=>`<button type="button" data-tab="${id}" ${selected === id ? 'class="selected" aria-current="page"' : ''}>${icon(symbol,19)} ${compact && id === 'inicio' ? 'Início' : label}</button>`).join('');
}

export function dashboard(data, state, demo, local) {
  if (data.billing?.allowed === false) {
    return `<main class="workspace-main dashboard-state"><div>
      ${data.restriction ? `<section class="panel-card plan-summary">
        <h2>${data.restriction.state === 'paused' ? 'Barbearia pausada' : 'Barbearia suspensa'}</h2>
        ${notification('Acesso restrito pela administração.','warning',data.restriction.reason)}
      </section>` : state.tab === 'configuracoes' ? settings(data, { confirming:state.confirming, limited:true }) : billingCard(data, state.confirming)}
      <div class="account-links"><a class="text-link" href="/painel?aba=configuracoes">${state.tab === 'configuracoes' ? 'Atualizar status' : 'Configurações'}</a>
      <button class="text-link" type="button" data-signout>Sair</button></div>
    </div></main>`;
  }
  const views = {inicio:overview,agenda,equipe:()=>records(data,'team'),servicos:()=>records(data,'service'),clientes:clients,financeiro:finance,galeria:photoManagement,configuracoes:settings};
  const environment = demo ? 'Modo demonstração' : local ? 'Ambiente local' : '';
  return `<div class="workspace" data-active-tab="${state.tab}">
    <aside class="workspace-sidebar" id="workspace-sidebar"><a href="/" class="workspace-brand"><span class="brand-icon">${icon('scissors',21)}</span><span>Nx<span class="accent">Barber</span></span></a>
      <div class="shop-chip"><span class="avatar">${html(initials(data.shop.name))}</span><div><strong>${html(data.shop.name)}</strong><small>${demo ? 'Barbearia de exemplo' : 'Minha barbearia'}</small></div></div>
      <nav aria-label="Menu do painel">${navButtons(operationTabs,state.tab)}<p class="sidebar-label">Barbearia</p>${navButtons(otherTabs,state.tab)}</nav>
      <div class="sidebar-bottom"><a href="${publicPath(data.shop.slug)}" target="_blank" rel="noopener">${icon('external',19)} Página de agendamento</a>${demo ? `<a href="/">${icon('logout',19)} Sair da demonstração</a>` : `<button type="button" data-signout>${icon('logout',19)} Sair</button>`}</div>
    </aside>
    <button type="button" class="workspace-scrim" tabindex="-1" data-dash-menu aria-label="Fechar menu"></button>
    <div class="workspace-body"><header class="workspace-top"><div><button type="button" class="icon-btn dashboard-menu" data-dash-menu aria-expanded="false" aria-controls="workspace-sidebar" aria-label="Abrir menu">${icon('menu')}</button><span>${html(data.shop.name)}</span></div><div>${environment ? `<span class="environment-tag">${notification(environment,'info')}</span>` : ''}<button class="btn btn-outline" data-copy-link>${icon('link',16)} Copiar link</button></div></header>
    <nav class="workspace-mobile-nav" aria-label="Acesso rápido">${navButtons(operationTabs,state.tab,true)}</nav>
    <main class="workspace-main">${(views[state.tab] || overview)(data,state)}</main></div></div>`;
}

export function editForm(type, data, item, day) {
  const x = item || {};
  let title, fields, label;
  if (type === 'team') {
    title = item ? 'Editar profissional' : 'Adicionar profissional';
    fields = field('Nome','name','text',x.name) + field('Função','title','text',x.title || 'Barbeiro') + field('Comissão (%)','commission','number',x.commission ?? 0,'required min="0" max="100" step="1"');
  } else if (type === 'service') {
    title = item ? 'Editar serviço' : 'Adicionar serviço';
    fields = field('Nome','name','text',x.name) + field('Duração (minutos)','duration','number',x.duration || 30,'required min="15" max="240"') + field('Preço (R$)','price','number',x.price != null ? x.price/100 : '', 'required min="0" max="100000" step="0.01"');
  } else if (type === 'booking') {
    const min = today();
    const initialDate = day < min ? min : day;
    const datePicker = panelDateField(initialDate,{label:'Escolher data do agendamento',min});
    return { title:'Novo agendamento', form:`<form id="dialog-form" class="panel-selects" data-kind="booking" data-slots>
      ${bookingFields(data,initialDate,datePicker)}
      <p class="slot-loading" data-slot-loading hidden>${loadingStatus('Buscando horários…')}</p>
      <div class="slot-feedback" data-slot-feedback hidden><div role="alert"></div><button type="button" class="btn btn-outline" data-retry-slots hidden>Tentar novamente</button></div>
    </form>`, label:'Agendar', submitDisabled:true };
  } else if (type === 'finance') {
    title = 'Novo lançamento';
    fields = field('Descrição','title') + select('Tipo','kind',[['income','Entrada'],['expense','Despesa']]) + field('Valor (R$)','amount','number','','required min="0.01" max="1000000" step="0.01"') + panelDateField(today(),{label:'Escolher data do lançamento'});
  } else {
    title = 'Publicar foto';
    label = 'Publicar';
    fields = field('Título da foto','title','text','','required maxlength="80"') + field('Arquivo de imagem','photo','file','','required accept="image/jpeg,image/png,image/webp"') + '<p class="full-width form-hint">JPG, PNG ou WebP até 4 MB.</p>';
  }
  const saveStatus = type === 'finance' ? '<div data-finance-saving role="status"></div>' : '';
  return {title, form:`<form id="dialog-form"${type === 'finance' ? ' class="panel-selects"' : ''} data-kind="${type}"><div class="form-grid">${fields}</div>${x.id ? `<input type="hidden" name="id" value="${html(x.id)}">` : ''}${saveStatus}<p class="form-error" role="alert"></p></form>`, label:label || 'Salvar'};
}
