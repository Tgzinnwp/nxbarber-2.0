# NxBarber

Aplicação de gestão para barbearias com página institucional, painel de administração e perfil de agendamento por barbearia.

## Rodar localmente

Com Node.js 24 ou posterior, execute `npm run dev` e abra [localhost:3000](http://localhost:3000/). O servidor escuta apenas no endereço local e abre o painel como proprietário de desenvolvimento. SQLite e fotos ficam em `.local/`. Para testar cadastro, login e saída, execute `npm run dev -- --accounts`. Use `NXBARBER_PORT` e `NXBARBER_DATA_DIR` para alterar a porta e o diretório local.

- `/` apresenta os recursos e a seleção de planos.
- `/demo` abre um painel com dados de exemplo e alterações temporárias.
- `/cadastro` cria a barbearia e o primeiro profissional.
- `/painel` gerencia agenda, equipe, serviços, clientes, financeiro e galeria.
- `/b/{endereço}` é o perfil de agendamento da barbearia. A página `/b/estudio-nx` é uma demonstração.

## Discloud

O `discloud.config` usa o padrão do NxBarber anterior, com `TYPE=site`, `ID=nxbarber`, a versão LTS atual do Node.js e `npm start`. O servidor de produção escuta em `0.0.0.0:8080` e oferece cadastro e login por e-mail e senha. [Requisitos da Discloud](https://docs.discloud.com/faq/general-questions/how-to-create-a-subdomain).

1. Se o NxBarber ainda não estiver cadastrado na Discloud, confirme que `ID` em `discloud.config` corresponde ao subdomínio reservado. Gere o ZIP com `npm run package:discloud` e envie `releases/nxbarber-discloud.zip` pelo painel da hospedagem. [Formato do ZIP](https://docs.discloud.com/faq/general-questions/what-is-the-root-of-the-project).
2. No GitHub, abra **Settings → Secrets and variables → Actions**. Em **Variables**, adicione `DISCLOUD_APP_ID` com o ID copiado da ficha do aplicativo na Discloud. Em **Secrets**, adicione `DISCLOUD_TOKEN` com o token da API da hospedagem e `NXBARBER_ENV_FILE` com o conteúdo completo do `.env` de produção, seguindo a seção abaixo. [Token da Discloud](https://docs.discloud.com/faq/general-questions/how-can-i-get-my-discloud-api-token) · [Secrets do GitHub](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
3. Para atualizar, envie as mudanças à branch `producao` e execute **Actions → Publicar na Discloud → Run workflow** nessa branch. A Action valida a cobrança, atualiza a aplicação existente e consulta `/healthz`. O banco SQLite e as fotos ficam em `data/` ou no `NXBARBER_DATA_DIR` configurado. Faça um backup antes da primeira atualização e mantenha o mesmo diretório de dados. [Action oficial da Discloud](https://github.com/discloud/deploy-action).

## Assinaturas NxBarber

O cadastro da barbearia inicia 14 dias de acesso sem cartão nos planos Starter, Profissional e Business, tanto no mensal quanto no anual. A partir do fim do teste, o painel oferece o Checkout. O acesso ao painel e a novas reservas volta após a Stripe confirmar o pagamento. Cobranças e faturas usam o e-mail da conta proprietária.

1. Na conta Stripe **NxSystems**, em modo de produção, abra **Workbench → API keys → Create restricted key**. Dê permissão de escrita a **Customers**, **Checkout Sessions** e **Customer Portal** e leitura a **Subscriptions** e **Invoices**. Salve a chave `rk_live_…` como `STRIPE_API_KEY`. O código já contém os seis IDs de preço de produção. [Chaves de API da Stripe](https://docs.stripe.com/keys).
2. Em **Workbench → Webhooks**, adicione um destino HTTPS para eventos da própria conta, com payload **Snapshot**. Use a origem atribuída ao NxBarber seguida de `/api/stripe/webhook` e copie o segredo de assinatura `whsec_…` desse destino para `STRIPE_WEBHOOK_SECRET`. [Configuração de webhooks](https://docs.stripe.com/webhooks).

   - `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`
   - `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`
   - `invoice.paid`, `invoice.payment_failed`

3. No **Portal do Cliente** de produção, salve a configuração com histórico de faturas e atualização da forma de pagamento habilitados. Deixe a edição de e-mail desativada para preservar o vínculo com a conta do NxBarber. Se habilitar recibos e avisos de pagamento, essas preferências se aplicam à conta Stripe inteira. [Configuração do Portal do Cliente](https://docs.stripe.com/customer-management/configure-portal) · [E-mails da Stripe](https://dashboard.stripe.com/settings/emails).
4. Preencha `NXBARBER_ENV_FILE` nos **Secrets** do GitHub com as três linhas abaixo. Substitua o domínio de exemplo pela origem HTTPS da aplicação, sem caminho. Se já existir um `.env` na Discloud, inclua nele todas as variáveis que precisam ser preservadas, pois a Action substitui o arquivo de produção. Mantenha as chaves no campo protegido do GitHub. [Arquivo de ambiente na Discloud](https://docs.discloud.com/faq/general-questions/.env-file).

   ```dotenv
   NXBARBER_PUBLIC_URL=https://nxbarber.discloud.app
   STRIPE_API_KEY=<chave-restrita-de-producao>
   STRIPE_WEBHOOK_SECRET=<segredo-do-webhook-de-producao>
   ```

5. Execute **Publicar na Discloud** na branch `producao`. No Workbench, confira o status HTTP `2xx` de uma entrega ao endpoint. Valide o Checkout e o Portal do Cliente ponta a ponta em um sandbox da Stripe antes de cobrar clientes. Em sandbox, use uma chave `rk_test_…`, o segredo do destino de teste e `NXBARBER_STRIPE_PRICES` com um JSON que mapeie `starter`, `profissional` e `business` para objetos com IDs `monthly` e `annual` da sandbox. [Ambientes de teste da Stripe](https://docs.stripe.com/sandboxes).

Execute `node --test scripts/billing.test.mjs` para verificar os seis pares de plano e periodicidade, incluindo a expiração do teste e a sincronização com eventos simulados da Stripe. Para testar o cadastro e o login em uma instância local com credenciais de sandbox, use `node --env-file-if-exists=.env server/index.mjs --dev --accounts`.

## Área administrativa

A rota `/administracao` usa uma sessão própria e exige uma chave do dono do NxBarber. Gere a chave e o hash em um terminal privado:

```sh
node --input-type=module -e "import {randomBytes,createHash} from 'node:crypto'; const key=randomBytes(32).toString('hex'); console.log('Chave administrativa: '+key); console.log('NXBARBER_ADMIN_TOKEN_HASH='+createHash('sha256').update(key).digest('hex'))"
```

Guarde a chave administrativa em um gerenciador de senhas. Em produção, acrescente apenas a linha `NXBARBER_ADMIN_TOKEN_HASH=…` ao secret `NXBARBER_ENV_FILE`, mantendo as demais linhas, e execute a Action **Publicar na Discloud**. Acesse `/administracao` e entre com a chave original. Trocar o hash invalida as sessões existentes. Para testar localmente, acrescente o hash ao `.env` e use o comando de execução com `--dev --accounts`.

O painel atualiza a lista de barbearias a cada cinco segundos e registra as ações no histórico administrativo. Pausar ou suspender uma barbearia bloqueia o painel e novas reservas. O controle de cobrança é separado e oferece consulta a faturas, pausa e retomada de cobranças futuras, além de cancelamento ao fim do ciclo ou sua reversão. A troca de plano mantém a periodicidade e aplica o novo preço no próximo ciclo.

Para executar ações de cobrança a partir do painel, a chave restrita da Stripe precisa de **Subscriptions: Write** e **Invoices: Read**. O restante das permissões da integração permanece conforme a seção de cobrança. [Permissões das chaves da Stripe](https://docs.stripe.com/keys#limit-access).

A exclusão permanente exige confirmar o endereço da barbearia e encerrar suas assinaturas pendentes na Stripe. Ela remove os cadastros e arquivos da barbearia no NxBarber. A conta de login do proprietário e o histórico financeiro mantido pela Stripe são preservados.

Execute `node --test scripts/billing.test.mjs scripts/admin.test.mjs` para verificar permissões, cobrança, restrições de acesso e exclusão com dados de teste.

O CPF e o nome completo do responsável ficam disponíveis no cadastro autenticado da barbearia e nos detalhes da área administrativa. Ao fim do teste grátis, a aba **Configurações** oferece o Checkout da Stripe para escolher a forma de pagamento e confirmar a assinatura. A data de fim do teste é exibida para consulta.

Em **Ajustar próxima cobrança**, o cancelamento pode ser programado até a próxima renovação. Um desconto adia e reduz apenas a próxima fatura de renovação elegível. Para habilitar descontos, inclua `invoice.created` no destino de webhook do NxBarber, habilite **Invoices: Write** e **Coupons: Write** na chave restrita e defina `NXBARBER_RENEWAL_DISCOUNTS=1`. O painel mostra quando a fatura ainda aguarda o evento da Stripe e quando o ajuste foi aplicado. [Finalização programada de faturas](https://docs.stripe.com/invoicing/scheduled-finalization).
