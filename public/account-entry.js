import { brand, field, html, icon } from './ui.js';

export function accountEntry(signup, search, loading = false) {
  const title = signup ? 'Cadastre sua barbearia.' : 'Acesse seu painel.';
  const description = signup ? 'Confirme seu e-mail para definir uma senha e cadastrar sua barbearia.' : 'Entre na sua conta para acessar sua agenda, equipe e financeiro.';
  return `<main class="account-layout"><div class="account-image" aria-hidden="true"></div><div class="account-card">
    ${brand()}<div class="eyebrow"><span></span> ${signup ? 'Primeiros passos' : 'Área do barbeiro'}</div>
    <h1>${title}</h1><p>${description}</p>
    ${loading ? `<p role="status">Carregando o formulário…</p><noscript><p>Ative o JavaScript para continuar.</p></noscript>
      <a class="text-link" href="">Recarregar a página</a>` : `<form method="post" id="auth-form" data-auth="${signup ? 'register' : 'login'}">
      ${field('E-mail','email','email','','required autocomplete="username" maxlength="254"')}
      ${signup ? '' : field('Senha','password','password','','required autocomplete="current-password" maxlength="128"')}
      <p class="form-error" role="alert"></p><button type="submit" class="btn btn-primary btn-large">${signup ? 'Enviar link de confirmação' : 'Entrar'}</button>
    </form>
    ${signup ? '' : '<a class="text-link" href="/recuperar-senha">Esqueci minha senha</a>'}
    <a class="text-link back-home" href="${signup ? '/painel' + html(search) : '/cadastro'}">${signup ? 'Já tenho conta' : 'Criar conta'}</a>`}
    <div class="account-links"><a class="text-link back-home" href="/">${icon('left',15)} Voltar ao início</a></div>
  </div></main>`;
}
