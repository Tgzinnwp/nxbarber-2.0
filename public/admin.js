import { api, brand, field, html, icon, modal, pendingButton, renderNotification, select, toast } from './ui.js';

const root = document.querySelector('#admin-root');
const dialog = document.querySelector('#dialog');
const plans = { starter:'Starter', profissional:'Profissional', business:'Business' };
const states = { active:'Ativa', paused:'Pausada', suspended:'Suspensa' };
const billingStatuses = {
  active:'Ativa', trialing:'Em teste', past_due:'Pagamento pendente', canceled:'Cancelada', unpaid:'Em aberto',
  incomplete:'Incompleta', incomplete_expired:'Expirada', paused:'Pausada', paid:'Paga', open:'Em aberto',
  draft:'Rascunho', void:'Anulada', uncollectible:'Incobrável'
};
const actions = {
  access:'Alteração de acesso', plan:'Troca de plano', pause_collection:'Cobrança pausada',
  resume_collection:'Cobrança retomada', schedule_cancel:'Cancelamento agendado',
  undo_cancel:'Cancelamento desfeito', delete:'Barbearia excluída'
};
const escape = html;
const formatDate = value => new Intl.DateTimeFormat('pt-BR',{
  dateStyle:'short', timeStyle:'short', timeZone:'America/Sao_Paulo'
}).format(value);
const dateOnly = value => new Intl.DateTimeFormat('pt-BR',{
  dateStyle:'short', timeZone:'America/Sao_Paulo'
}).format(value);
let authenticated = false;
let query = '';
let page = 1;
let pages = 1;
let shops = [];
let dataKey = '';
let listVersion = 0;
let detailShop = null;
let searchTimer;

function login(message = '') {
  authenticated = false;
  listVersion++;
  if (dialog.open) dialog.close();
  root.removeAttribute('aria-busy');
  root.innerHTML = `<main class="panel-card admin-login">${brand()}
    <h1>Administração</h1><form data-login>
      ${field('Chave administrativa','token','password','','required autocomplete="current-password" maxlength="64"')}
      <p role="alert">${escape(message)}</p>
      <button class="btn btn-outline" type="submit">${icon('check',16)} Entrar</button>
    </form></main>`;
}

function panel() {
  authenticated = true;
  query = '';
  page = 1;
  dataKey = '';
  root.removeAttribute('aria-busy');
  root.innerHTML = `
    <header class="admin-header"><div class="frame">${brand()}<button type="button" class="btn btn-outline" data-logout>${icon('logout',16)} Sair</button></div></header>
    <main class="frame admin-main">
      <h1>Barbearias</h1>
      <div class="admin-toolbar">
        ${field('Buscar barbearias','search','search','','placeholder="Nome, endereço ou e-mail" maxlength="100" data-search')}
        <div class="admin-controls">
          <button class="btn btn-outline" type="button" data-refresh>${icon('clock',16)} Atualizar</button>
          <button class="btn btn-outline" type="button" data-audit>${icon('grid',16)} Histórico</button>
        </div>
      </div>
      <p class="admin-status" data-status>Carregando barbearias…</p>
      <p role="alert" data-load-error></p>
      <section class="panel-card admin-table"><div class="table-wrap" data-list></div></section>
      <div class="admin-pagination" data-pages hidden>
        <button type="button" class="btn btn-outline" data-page="-1">Anterior</button>
        <span></span><button type="button" class="btn btn-outline" data-page="1">Próxima</button>
      </div>
    </main>`;
  void refresh();
}

function list(data) {
  shops = data.shops;
  page = data.page;
  pages = data.pages;
  root.querySelector('[data-status]').textContent = `${data.total} barbearia${data.total === 1 ? '' : 's'} · Atualização automática a cada 5 segundos`;
  const markup = shops.length ? `<table><thead>
    <tr><th>Barbearia</th><th>Plano</th><th>Acesso</th><th>Assinatura</th><th>Equipe</th><th><span class="sr-only">Ações</span></th></tr></thead>
    <tbody>${shops.map(shop => `<tr>
      <td><strong>${escape(shop.name)}</strong><small>${escape(shop.email ?? shop.slug)}</small></td>
      <td>${escape(plans[shop.plan])}<small>${shop.cycle === 'annual' ? 'Anual' : 'Mensal'}</small></td>
      <td><span class="admin-state" data-state="${escape(shop.state)}">${escape(states[shop.state])}</span></td>
      <td>${escape(billingStatuses[shop.billingStatus] ?? 'Sem assinatura')}</td>
      <td>${shop.barbers}</td>
      <td><button class="btn btn-outline" type="button" data-shop="${escape(shop.id)}" aria-label="Gerenciar ${escape(shop.name)}">Gerenciar</button></td>
    </tr>`).join('')}</tbody></table>` : '<p class="panel-card">Nenhuma barbearia encontrada.</p>';
  root.querySelector('[data-list]').innerHTML = markup;
  const pagination = root.querySelector('[data-pages]');
  pagination.hidden = pages <= 1;
  pagination.querySelector('span').textContent = `Página ${page} de ${pages}`;
  pagination.querySelector('[data-page="-1"]').disabled = page <= 1;
  pagination.querySelector('[data-page="1"]').disabled = page >= pages;
}

async function refresh() {
  const version = ++listVersion;
  try {
    const result = await api('admin/shops?' + new URLSearchParams({search:query,page}));
    if (version !== listVersion || !authenticated) return;
    root.querySelector('[data-load-error]').textContent = '';
    const key = JSON.stringify(result);
    if (key !== dataKey) list(result);
    dataKey = key;
  } catch (error) {
    if (version !== listVersion) return;
    if (error.status === 401) login('Sessão encerrada. Entre novamente.');
    else {
      root.querySelector('[data-load-error]').textContent = error.message;
      root.querySelector('[data-status]').textContent = 'Atualização indisponível.';
      dataKey = '';
    }
  }
}

function form(action, fields, label, symbol = 'check') {
  return `<form data-action="${action}">${fields}<p role="alert"></p>
    <button class="btn btn-outline" type="submit">${icon(symbol,16)} ${label}</button>
  </form>`;
}

function openShop(shop) {
  detailShop = shop.id;
  modal(escape(shop.name),`<div class="admin-detail">
    <p>${shop.bookings} agendamentos · <a class="text-link" href="/b/${encodeURIComponent(shop.slug)}" target="_blank" rel="noopener">Página pública</a></p>
    <section><h3>Acesso</h3>${form('access',`
      ${select('Estado da barbearia','state',Object.entries(states),shop.state)}
      ${field('Motivo exibido à barbearia','reason','text',shop.reason,'maxlength="240"')}
      <p class="form-hint">Pausar ou suspender bloqueia o acesso ao painel e novas reservas.</p>`,'Salvar acesso')}
    </section>
    <section><h3>Plano</h3>${form('plan',`
      ${select('Plano da barbearia','plan',Object.entries(plans),shop.plan)}
      <p class="form-hint">A troca mantém a periodicidade. Em uma assinatura ativa, o novo preço vale para o próximo ciclo.</p>`,'Salvar plano')}
    </section>
    <section><h3>Cobrança na Stripe</h3><div data-billing-detail role="status">Consultando assinatura e faturas…</div></section>
    <section class="admin-danger"><h3>Excluir barbearia</h3>${form('delete',`
      <p>A exclusão é permanente. Digite <strong>${escape(shop.slug)}</strong> para confirmar.</p>
      ${field('Endereço da barbearia','confirmation','text','','required maxlength="55"')}`,'Excluir definitivamente','trash')}
    </section>
  </div>`);
  void showBilling(shop.id);
}

async function showBilling(shopId) {
  const element = dialog.querySelector('[data-billing-detail]');
  try {
    const { subscription, invoices } = await api('admin/billing?' + new URLSearchParams({shop:shopId}));
    if (!element.isConnected || detailShop !== shopId) return;
    const stripeLink = ({dashboardUrl}, label) =>
      `<a class="text-link" href="${escape(dashboardUrl)}" target="_blank" rel="noopener">${escape(label)}</a>`;
    const editable = subscription && !['canceled','incomplete_expired'].includes(subscription.status);
    const paymentButton = subscription?.collectionPaused
      ? form('resume_collection','','Retomar cobranças futuras')
      : form('pause_collection','<p class="form-hint">Faturas que surgirem durante a pausa serão anuladas.</p>','Pausar cobranças futuras','pause');
    const renewalButton = subscription?.cancelScheduled
      ? form('undo_cancel','','Desfazer cancelamento')
      : form('schedule_cancel','','Cancelar no fim do ciclo');
    element.removeAttribute('role');
    element.innerHTML = `
      ${subscription ? `<p>Assinatura ${escape(billingStatuses[subscription.status] ?? subscription.status)} · ${stripeLink(subscription,'Abrir na Stripe')}</p>`
        : '<p>Sem assinatura na Stripe.</p>'}
      ${editable ? `<div class="admin-controls">${paymentButton}${renewalButton}</div>` : ''}
      ${invoices.length ? `<ul class="admin-invoices">${invoices.map(invoice => `<li>
        <span>${stripeLink(invoice,invoice.number ?? 'Fatura')} · ${dateOnly(invoice.created * 1000)}</span>
        <span>${escape(new Intl.NumberFormat('pt-BR',{style:'currency',currency:invoice.currency.toUpperCase()}).format(invoice.amount / 100))} · ${escape(billingStatuses[invoice.status] ?? invoice.status)}</span>
      </li>`).join('')}</ul>` : '<p>Sem faturas registradas.</p>'}`;
  } catch (error) {
    if (element.isConnected && detailShop === shopId) renderNotification(element,error.message,'error');
  }
}

async function showAudit() {
  detailShop = null;
  modal('Histórico administrativo','<div data-audit-list role="status">Carregando histórico…</div>');
  const element = dialog.querySelector('[data-audit-list]');
  try {
    const { records } = await api('admin/audit');
    if (!element.isConnected) return;
    element.removeAttribute('role');
    element.innerHTML = records.length ? `<ul class="admin-audit">${records.map(record => `<li>
      <strong>${escape(actions[record.action] ?? record.action)}</strong>
      <small>${escape(record.name ?? 'Barbearia excluída')} · ${formatDate(record.created)}${record.detail ? ' · ' + escape(states[record.detail] ?? plans[record.detail] ?? record.detail) : ''}</small>
    </li>`).join('')}</ul>` : '<p>Nenhuma ação registrada.</p>';
  } catch (error) {
    if (element.isConnected) renderNotification(element,error.message,'error');
  }
}

document.addEventListener('submit', async event => {
  const target = event.target;
  if (!target.matches('[data-action], [data-login]')) return;
  event.preventDefault();
  const body = Object.fromEntries(new FormData(target));
  const feedback = target.querySelector('[role="alert"]');
  const restore = pendingButton(event.submitter,'Processando…');
  feedback.textContent = '';
  try {
    if (target.hasAttribute('data-login')) {
      target.elements.token.value = '';
      await api('admin/login',body);
      panel();
      return;
    }
    const action = target.dataset.action;
    const result = await api('admin/shops',{...body,action,id:detailShop});
    dialog.close();
    toast(result.photosPending ? 'Barbearia excluída. A limpeza de arquivos será retomada automaticamente.' : 'Alteração concluída.',result.photosPending ? 'warning' : 'success');
    await refresh();
  } catch (error) {
    if (error.status === 401 && authenticated) login('Sessão encerrada. Entre novamente.');
    else renderNotification(feedback,error.message,error.status === 409 ? 'warning' : 'error');
  } finally {
    restore();
  }
});

document.addEventListener('click', async event => {
  const target = event.target.closest('button');
  if (!target) return;
  const { dataset } = target;
  if ('close' in dataset) dialog.close();
  if ('refresh' in dataset) await refresh();
  if ('audit' in dataset) await showAudit();
  if (dataset.shop) {
    const shop = shops.find(item => item.id === dataset.shop);
    if (shop) openShop(shop);
  }
  if (dataset.page) {
    page += Number(dataset.page);
    await refresh();
  }
  if ('logout' in dataset) {
    try {
      await api('admin/logout',{});
      login();
    } catch (error) {
      toast(error.message,'error');
    }
  }
});

root.addEventListener('input', event => {
  if (!event.target.matches('[data-search]')) return;
  query = event.target.value;
  page = 1;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(refresh,250);
});

try {
  const session = await api('admin/session');
  if (session.authenticated) panel();
  else login();
} catch (error) {
  login(error.message);
}
setInterval(() => { if (authenticated && !document.hidden) void refresh(); },5000);
