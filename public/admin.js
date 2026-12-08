import { api, brand, field, html, icon, mins, modal, pendingButton, renderNotification, responsibleInputs, select, time, toast, today } from './ui.js';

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
  undo_cancel:'Cancelamento desfeito', delete:'Barbearia excluída', profile:'Cadastro atualizado',
  close_account:'Conta encerrada', adjust_renewal:'Ajuste da próxima cobrança'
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

function login(message = '', mfa = false) {
  authenticated = false;
  listVersion++;
  if (dialog.open) dialog.close();
  root.removeAttribute('aria-busy');
  root.innerHTML = `<main class="account-layout"><div class="account-image" aria-hidden="true"></div>
    <div class="account-card">${brand()}
    <div class="eyebrow"><span></span> Administração</div>
    <h1>${mfa ? 'Confirme seu acesso' : 'Bem-vindo de volta'}</h1>
    <p>${mfa ? 'Digite o código da conta NxBarber no Google Authenticator.' : 'Entre com seu usuário e senha para acessar a administração.'}</p>
    <form method="post" data-login="${mfa ? 'verify' : 'login'}">
      ${mfa ? field('Código de seis dígitos','code','text','','required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"') :
        field('Usuário','username','text','','required autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254"') +
        field('Senha','password','password','','required autocomplete="current-password" maxlength="128"') +
        '<button type="button" class="text-link admin-show-password" data-show-password aria-pressed="false">Mostrar senha</button>'}
      <p class="form-error" role="alert">${escape(message)}</p>
      <button class="btn btn-primary btn-large" type="submit">${mfa ? 'Confirmar acesso' : 'Entrar'}</button>
    </form>${mfa ? '<button type="button" class="text-link back-home" data-logout>Voltar ao login</button>' : ''}
    </div></main>`;
  root.querySelector(mfa ? '[name="code"]' : '[name="username"]').focus();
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
      <section class="panel-card admin-table" data-list></section>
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
  const columns = ['Barbearia', 'Plano', 'Acesso', 'Assinatura', 'Equipe', 'Ações'];
  const mobileLabel = index => `<span class="admin-mobile-label" aria-hidden="true">${columns[index]}</span>`;
  const markup = shops.length ? `<table role="table" aria-label="Barbearias cadastradas"><thead role="rowgroup">
    <tr role="row">${columns.map(label => `<th scope="col" role="columnheader">${label}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${shops.map(shop => `<tr role="row">
      <td role="cell" class="admin-shop-identity"><strong>${escape(shop.name)}</strong><small>${escape(shop.email ?? shop.slug)}</small></td>
      <td role="cell">${mobileLabel(1)}${escape(plans[shop.plan])}<small>${shop.cycle === 'annual' ? 'Anual' : 'Mensal'}</small></td>
      <td role="cell">${mobileLabel(2)}<span class="admin-state" data-state="${escape(shop.state)}">${escape(states[shop.state])}</span></td>
      <td role="cell">${mobileLabel(3)}${escape(billingStatuses[shop.billingStatus] ?? 'Sem assinatura')}</td>
      <td role="cell">${mobileLabel(4)}${shop.barbers}</td>
      <td role="cell" class="admin-shop-action"><button class="btn btn-outline" type="button" data-shop="${escape(shop.id)}" aria-label="Gerenciar ${escape(shop.name)}">Gerenciar</button></td>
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
    <section><h3>Dados cadastrados</h3><div data-profile-detail role="status">Carregando cadastro…</div></section>
    <section><h3>Acesso</h3>${form('access',`
      ${select('Estado da barbearia','state',Object.entries(states),shop.state)}
      ${field('Motivo exibido à barbearia','reason','text',shop.reason,'maxlength="240"')}
      <p class="form-hint">Pausar ou suspender bloqueia o acesso ao painel e novas reservas.</p>`,'Salvar acesso')}
    </section>
    <section><h3>Plano</h3>${form('plan',`
      ${select('Plano da barbearia','plan',Object.entries(plans),shop.plan)}
      ${select('Periodicidade da assinatura','cycle',[['monthly','Mensal'],['annual','Anual']],shop.cycle,
        shop.billingStatus && !['canceled','incomplete_expired'].includes(shop.billingStatus) ? 'disabled' : '')}
      <p class="form-hint">A periodicidade pode ser editada antes da assinatura ou após seu encerramento. Em uma assinatura ativa, o novo preço vale para o próximo ciclo.</p>`,'Salvar plano')}
    </section>
    <section><h3>Cobrança na Stripe</h3><div data-billing-detail role="status">Consultando assinatura e faturas…</div></section>
    <section class="admin-danger"><h3>Excluir barbearia</h3>${form('delete',`
      <p>A exclusão é permanente. Digite <strong>${escape(shop.slug)}</strong> para confirmar.</p>
      ${field('Endereço da barbearia','confirmation','text','','required maxlength="55"')}`,'Excluir definitivamente','trash')}
    </section>
    <section class="admin-danger"><h3>Encerrar conta</h3>${form('close_account',`
      <p>Remove a barbearia, o login e todas as sessões do titular. Digite <strong>${escape(shop.slug)}</strong> para confirmar.</p>
      ${field('Endereço da barbearia','confirmation','text','','required maxlength="55"')}`,'Encerrar conta e remover dados','trash')}
    </section>
  </div>`);
  void showProfile(shop.id);
  void showBilling(shop.id);
}

async function showProfile(shopId) {
  const element = dialog.querySelector('[data-profile-detail]');
  try {
    const profile = await api('admin/profile?' + new URLSearchParams({shop:shopId}));
    if (!element.isConnected || detailShop !== shopId) return;
    element.removeAttribute('role');
    element.innerHTML = `
      <p>Cadastro em <strong>${formatDate(profile.created)}</strong> · Fim do teste grátis em <strong>${formatDate(profile.trialEndsAt)}</strong></p>
      ${form('profile',`<div class="form-grid">
        ${field('Nome da barbearia','name','text',profile.name,'required maxlength="70"')}
        ${field('Endereço público da página','slug','text',profile.slug,'required maxlength="55"')}
        ${field('E-mail da conta','email','email',profile.email,'required maxlength="254"')}
        ${field('Nome do barbeiro titular','barber','text',profile.barber,'required maxlength="100"')}
        ${responsibleInputs(profile.responsible)}
        ${field('Telefone','phone','tel',profile.phone,'maxlength="24"')}
        ${field('Endereço físico','address','text',profile.address,'maxlength="150"')}
        ${field('Abertura','opens','time',time(profile.opens))}
        ${field('Fechamento','closes','time',time(profile.closes))}
        <label class="field full-width"><span>Descrição</span><textarea name="description" maxlength="280" rows="3">${escape(profile.description)}</textarea></label>
      </div><p class="form-hint">O endereço público define o link da página. Alterar o e-mail encerra as sessões da barbearia.</p>`,'Salvar cadastro')}`;
  } catch (error) {
    if (element.isConnected && detailShop === shopId) renderNotification(element,error.message,'error');
  }
}

async function showBilling(shopId) {
  const element = dialog.querySelector('[data-billing-detail]');
  try {
    const { subscription, invoices, canScheduleDiscount, renewal } = await api('admin/billing?' + new URLSearchParams({shop:shopId}));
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
    const adjustmentForm = form('adjust_renewal',`
      ${select('Motivo do ajuste','reason',canScheduleDiscount ? [['cancel','Cancelamento'],['discount','Desconto']] : [['cancel','Cancelamento']], 'cancel')}
      ${field('Data do ajuste','date','date','','required min="' + today() + '"')}
      <div data-discount-fields hidden>${field('Desconto (%)','percent','number','','min="0.01" max="100" step="0.01" disabled')}
        <p class="form-hint">O desconto vale para a próxima fatura. Escolha uma data posterior à próxima renovação.</p>
      </div>
      ${canScheduleDiscount ? '' : '<p class="form-hint">O desconto precisa ser habilitado na integração da Stripe.</p>'}
      <p class="form-hint">A data escolhida será aplicada às 12h de Brasília. O cancelamento encerra a assinatura até a próxima renovação.</p>`,'Salvar ajuste');
    element.removeAttribute('role');
    element.innerHTML = `
      ${subscription ? `<p>Assinatura ${escape(billingStatuses[subscription.status] ?? subscription.status)} · ${stripeLink(subscription,'Abrir na Stripe')}</p>`
        : '<p>Sem assinatura na Stripe.</p>'}
      ${subscription?.cancelAt ? `<p>Cancelamento agendado para <strong>${formatDate(subscription.cancelAt * 1000)}</strong></p>`
        : editable && subscription?.currentPeriodEnd ? `<p>Próxima renovação em <strong>${formatDate(subscription.currentPeriodEnd * 1000)}</strong></p>` : ''}
      ${editable ? `<div class="admin-controls">${paymentButton}${renewalButton}</div>` : ''}
      ${renewal ? `<p>Desconto de ${renewal.percent}% na próxima fatura · ${renewal.appliedAt ? 'Fatura programada' : 'Aguardando emissão da fatura'} para ${formatDate(renewal.finalizeAt * 1000)}</p>`
        : subscription?.canAdjustRenewal && subscription.currentPeriodEnd ? `<details><summary>Ajustar próxima cobrança</summary>${adjustmentForm}</details>` : ''}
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
      const step = target.dataset.login;
      if (step === 'verify') target.elements.code.value = '';
      const result = await api('admin/' + step,body);
      if (result.mfaRequired) login('', true);
      else if (step === 'verify' && result.ok) panel();
      return;
    }
    const action = target.dataset.action;
    if (action === 'profile') {
      body.opens = mins(body.opens);
      body.closes = mins(body.closes);
    }
    const result = await api('admin/shops',{...body,action,id:detailShop});
    dialog.close();
    toast(result.emailPending ? 'Perfil salvo. O novo e-mail precisa ser confirmado pelo titular.' : result.photosPending ? 'Barbearia excluída. A limpeza de arquivos será retomada automaticamente.' : 'Alteração concluída.',result.photosPending ? 'warning' : 'success');
    await refresh();
  } catch (error) {
    if (error.status === 401 && target.dataset.login === 'verify') login(error.message);
    else if (error.status === 401 && authenticated) { dialog.close(); login(error.message); }
    else renderNotification(feedback,error.message,error.status === 409 ? 'warning' : 'error');
  } finally {
    restore();
  }
});

dialog.addEventListener('change', event => {
  const select = event.target;
  if (select.name !== 'reason' || select.form?.dataset.action !== 'adjust_renewal') return;
  const discount = select.value === 'discount';
  const form = select.form;
  form.querySelector('[data-discount-fields]').hidden = !discount;
  form.elements.percent.disabled = !discount;
  form.elements.percent.required = discount;
});

document.addEventListener('click', async event => {
  const target = event.target.closest('button');
  if (!target) return;
  const { dataset } = target;
  if ('showPassword' in dataset) {
    const input = target.form.elements.password;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    target.textContent = show ? 'Ocultar senha' : 'Mostrar senha';
    target.setAttribute('aria-pressed', String(show));
  }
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
  else login('', session.mfaRequired);
} catch (error) {
  login(error.message);
}
setInterval(() => { if (authenticated && !document.hidden) void refresh(); },5000);
