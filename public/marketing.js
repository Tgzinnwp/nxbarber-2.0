import { brand, cash, gallery, icon, photoSamples } from './ui.js';

export const plans = [
  { id:'starter', name:'Starter', month:3990, year:39900, features:['1 profissional','Agendamentos ilimitados','Link de agendamento','Clientes, serviços e galeria'] },
  { id:'profissional', name:'Profissional', month:6990, year:69900, features:['Até 5 profissionais','Tudo do Starter','Caixa e comissões'] },
  { id:'business', name:'Business', month:11990, year:119900, features:['Até 15 profissionais','Tudo do Profissional'] }
];

export function pricing(cycle = 'monthly', demoOnly = false) {
  const annual = cycle === 'annual';
  return `<div class="billing-toggle" data-scroll-reveal aria-label="Período de cobrança">
    <button type="button" class="${!annual ? 'selected' : ''}" aria-pressed="${!annual}" data-billing="monthly">Mensal</button>
    <button type="button" class="${annual ? 'selected' : ''}" aria-pressed="${annual}" data-billing="annual">Anual <span>2 meses de desconto</span></button>
  </div>
  <div class="plan-grid">${plans.map((plan, index) => `<article class="plan ${plan.id === 'profissional' ? 'featured beam' : ''}" data-scroll-reveal="${index}">
    <div class="plan-top"><h3>${plan.name}</h3>${plan.id === 'profissional' ? '<span class="plan-pill">Recomendado</span>' : ''}</div>
    <div class="plan-price"><strong>${cash(annual ? plan.year : plan.month)}</strong><span>/ ${annual ? 'ano' : 'mês'}</span></div>
    ${demoOnly ? '' : `<a class="btn ${plan.id === 'profissional' ? 'btn-primary' : 'btn-outline'}" href="/cadastro?plano=${plan.id}&ciclo=${cycle}">Testar ${plan.name}</a>`}
    <ul>${plan.features.map(feature => `<li>${icon('check',16)}${feature}</li>`).join('')}</ul>
  </article>`).join('')}</div>`;
}

const services = [
  ['calendar','Agenda online','Receba reservas pelo seu link.'],
  ['users','Equipe','Organize horários e comissões.'],
  ['wallet','Caixa','Veja entradas, despesas e saldo.'],
  ['image','Galeria de cortes','Publique fotos na página da barbearia.']
];
const stripItems = services.map(([symbol,label]) => `<li>${icon(symbol,20)} ${label}</li>`).join('');
const faq = [
  ['Cliente precisa de conta para agendar?', 'Não. A reserva pelo seu link pede nome e telefone.'],
  ['Quantos barbeiros posso cadastrar?', 'Um no Starter, até 5 no Profissional e até 15 no Business.'],
  ['Onde chegam as reservas?', 'Na agenda do profissional escolhido, dentro do painel.'],
  ['Posso publicar minhas fotos?', 'Sim. Envie fotos JPG, PNG ou WebP de até 4 MB pelo painel.']
];

function preview() {
  const dates = ['SEG','TER','QUA','QUI','SEX'];
  const cells = [
    [1,1,'Lucas Martins','Corte clássico','beige'], [2,2,'Pedro Lima','Barba completa','neutral'],
    [4,1,'Rafael Silva','Corte + barba','amber'], [3,3,'Matheus Costa','Degradê','beige'],
    [5,3,'João Ribeiro','Corte clássico','neutral'], [2,4,'Bruno Alves','Degradê','amber'],
    [4,4,'André Santos','Corte clássico','beige']
  ];
  return `<div class="preview-shell beam" data-scroll-reveal aria-label="Exemplo de agenda no painel NxBarber">
    <div class="preview-chrome"><div><i></i><i></i><i></i></div><span>Painel NxBarber</span><a href="/demo">${icon('external',15)} Abrir demo</a></div>
    <div class="preview-workspace">
      <aside class="preview-side">
        <div class="preview-name"><span class="brand-icon">${icon('scissors',16)}</span><span>Estúdio NX</span></div>
        <nav aria-label="Explorar o painel demonstrativo">${[['inicio','grid','Visão geral'],['agenda','calendar','Agenda'],['equipe','users','Equipe'],['financeiro','wallet','Caixa'],['galeria','image','Galeria']].map(([tab,symbol,label]) => `<a href="/demo?aba=${tab}" class="preview-link ${tab === 'agenda' ? 'selected' : ''}">${icon(symbol,15)} ${label}</a>`).join('')}</nav>
      </aside>
      <div class="preview-main">
        <div class="preview-title"><strong>Agenda</strong><a class="mini-button" href="/b/estudio-nx#agendar">${icon('plus',14)} Novo agendamento</a></div>
        <div class="preview-date"><strong>18 – 22 de maio</strong><span>Todos os profissionais ${icon('down',13)}</span></div>
        <div class="preview-calendar"><div class="calendar-spacer"></div>${dates.map((day,i) => `<div class="preview-day ${i === 2 ? 'selected' : ''}">${day}<b>${18 + i}</b></div>`).join('')}
          ${['09:00','10:00','11:00','12:00'].map((hour,y) => `<div class="preview-hour">${hour}</div>${dates.map((_,x) => {
            const cell = cells.find(([cx,cy]) => cx === x+1 && cy === y+1);
            return `<div class="preview-cell">${cell ? `<div class="preview-booking ${cell[4]}"><b>${cell[2]}</b><span>${cell[3]}</span></div>` : ''}</div>`;
          }).join('')}`).join('')}
        </div>
      </div>
    </div>
  </div>`;
}

export function landing(demoOnly = false) {
  return `<header class="site-header landing-header"><div class="frame"><a href="/" class="landing-wordmark">Nx<span class="accent">Barber</span></a>
    <nav aria-label="Acesso à plataforma"><a class="text-link" href="/demo">Demonstração</a>${demoOnly ? '' : '<a class="btn btn-outline" href="/painel">Entrar</a>'}</nav></div></header>
  <main>
    <section class="hero" aria-labelledby="hero-heading">
      <div class="hero-shade"></div><div class="hero-photo" role="img" aria-label="Barbeiro realizando um corte com máquina"></div><div class="hero-fade"></div>
      <div class="frame hero-inner">
        <div class="hero-copy"><div class="eyebrow"><span></span> Gestão para barbearias</div>
          <h1 id="hero-heading"><span>Corte afiado.</span> <em>Gestão em dia.</em></h1>
          <p>O NxBarber reúne agenda online, equipe e caixa num só painel para sua barbearia.</p>
          <div class="hero-actions">${demoOnly
            ? `<a class="btn btn-primary btn-large" href="/demo">${icon('play',17)} Explorar demonstração</a><a class="btn btn-outline btn-large" href="/b/estudio-nx#agendar">Simular agendamento</a>`
            : `<a class="btn btn-primary btn-large" href="/cadastro">Testar grátis</a><a class="btn btn-outline btn-large" href="/demo">${icon('play',17)} Ver demonstração</a>`}</div>
          <div class="hero-note">${icon('check',15)} ${demoOnly ? 'Dados fictícios <span></span> Sem cadastro' : '14 dias grátis <span></span> Sem cartão'}</div>
        </div>
      </div>
    </section>
    <section class="feature-strip" aria-label="Recursos do NxBarber">
      <div class="strip-window"><div class="strip-track">
        <ul class="strip-group">${stripItems}</ul>
        <ul class="strip-group" aria-hidden="true">${stripItems}</ul>
      </div></div>
      <button class="icon-btn strip-toggle" type="button" data-strip-toggle aria-label="Pausar faixa de recursos">${icon('pause',16)}</button>
    </section>
    <section class="section frame" id="recursos">
      <div class="section-heading"><div class="eyebrow" data-scroll-reveal><span></span> O painel</div><h2>Da agenda <em>ao caixa.</em></h2></div>
      ${preview()}
      <div class="feature-grid">${services.map(([symbol,title,detail],index) => `<article class="feature-card" data-scroll-reveal="${index}"><div class="module-icon">${icon(symbol)}</div><h3>${title}</h3><p>${detail}</p></article>`).join('')}</div>
    </section>
    <section class="gallery-section" id="galeria"><div class="frame gallery-layout">
      <div class="section-heading"><div class="eyebrow" data-scroll-reveal><span></span> Sua vitrine</div><h2>Cortes em<br><em>destaque.</em></h2><p data-scroll-reveal>Mostre seu trabalho e receba reservas no mesmo link.</p><a class="text-link" href="/b/estudio-nx" data-scroll-reveal>Ver vitrine de exemplo ${icon('external',16)}</a></div>
      ${gallery(photoSamples, 'showcase', 1, { revealOnScroll:true })}
    </div></section>
    <section class="section frame pricing-section" id="planos">
      <div class="section-heading centered"><div class="eyebrow" data-scroll-reveal><span></span> Planos</div><h2>Do solo <em>à equipe.</em></h2></div>
      <div id="pricing-content">${pricing('monthly',demoOnly)}</div>
    </section>
    <section class="faq-section frame" id="duvidas"><div class="section-heading"><h2>Dúvidas <em>rápidas.</em></h2></div><div class="faq-list">${faq.map(([question,answer]) => `<details data-scroll-reveal><summary>${question}${icon('plus',18)}</summary><p>${answer}</p></details>`).join('')}</div></section>
  </main>
  <footer class="site-footer"><div class="frame">
    <div class="footer-glass" data-scroll-reveal>${brand()}<div class="footer-links"><a href="#recursos">Recursos</a><a href="#planos">Planos</a>${demoOnly ? '<a href="/b/estudio-nx">Agendamento de exemplo</a>' : '<a href="/painel">Acessar painel</a>'}</div>${demoOnly ? '<a class="btn btn-outline" href="/demo">Abrir painel demo</a>' : '<a class="btn btn-outline" href="/cadastro">Testar grátis</a>'}</div>
    <div class="footer-wordmark" aria-hidden="true">NxBarber</div>
    <div class="footer-base" data-scroll-reveal><span>© ${new Date().getFullYear()} NxBarber</span><a href="https://nxsystems.store/" target="_blank" rel="noopener noreferrer">Criado por <strong>Nexus Systems</strong> ${icon('external',15)}</a></div>
  </div></footer>`;
}
