# NxBarber

Aplicação de gestão para barbearias com página institucional, painel de administração e perfil de agendamento por barbearia.

## Rodar localmente

Com Node.js 24 ou posterior, execute `npm ci`. Crie um banco PostgreSQL de desenvolvimento e defina `DATABASE_URL=postgresql://usuario:senha@localhost:5432/nxbarber_dev` em um `.env` local com suas credenciais. Execute `npm run dev` e abra [localhost:3000](http://localhost:3000/). O servidor escuta apenas no endereço local e abre o painel como proprietário de desenvolvimento. O PostgreSQL guarda os cadastros e agendamentos. As fotos ficam em `.local/photos/`. Para testar cadastro, login e saída, execute `npm run dev -- --accounts`. Use `NXBARBER_PORT` e `NXBARBER_DATA_DIR` para alterar a porta e o diretório local.

Execute `npm test` para validar cadastro, agenda, administração, cobrança e galeria em PostgreSQL embarcado (PGlite). Os testes criam bancos temporários em memória.

Para testar a confirmação por e-mail, rode `npm run dev -- --accounts`, solicite um cadastro e abra o link gravado em `.local/email-outbox/`. Se `NXBARBER_DATA_DIR` estiver configurado, a caixa de saída fica nesse diretório. O modo local grava os links em disco, sem enviar e-mails reais.

- `/` apresenta os recursos e a seleção de planos.
- `/demo` abre um painel com dados de exemplo e alterações temporárias.
- `/cadastro` cria a barbearia e o primeiro profissional.
- `/painel` gerencia agenda, equipe, serviços, clientes, financeiro e galeria.
- `/b/{endereço}` é o perfil de agendamento da barbearia. A página `/b/estudio-nx` é uma demonstração.

Cada barbearia pode armazenar até 40 fotos e 40 MB na galeria, com até 4 MB por arquivo e 10 tentativas de envio a cada 15 minutos. A cota inclui as fotos já salvas. O espaço é liberado após a remoção do arquivo. O contador de tentativas é mantido por processo.

## Publicar na Hostinger pelo GitHub

O NxBarber roda como uma aplicação web Node.js com PostgreSQL. Na inicialização, o servidor cria o esquema privado `nxbarber` e aplica a migração de `drizzle/postgres/` em uma transação. A versão fica registrada no banco para os próximos deploys. O usuário da conexão deve poder criar o esquema e suas tabelas. Este projeto parte de um banco vazio.

1. Envie as alterações para a branch `producao` de `Tgzinnwp/nxbarber-2.0`. Inclua o `package-lock.json`, o arquivo `hostinger.cjs` e todos os arquivos de `server/`, `drizzle/` e `public/` usados pela versão que será publicada.
2. No hPanel, adicione um site do tipo **Aplicação web Node.js**, conecte o repositório do GitHub e use os valores abaixo. [Guia de publicação da Hostinger](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)

   | Campo no hPanel | Valor para o NxBarber |
   | --- | --- |
   | Branch | `producao` |
   | Diretório raiz | Raiz do repositório (`.`) |
   | Framework | Other |
   | Versão do Node.js | 24.x |
   | Gerenciador de pacotes | npm |
   | Comando de build | None |
   | Diretório de saída | Deixe em branco |
   | Arquivo de entrada | `hostinger.cjs` |

3. No painel da aplicação Node.js, abra **Database → Connect → Supabase** e escolha **Create a new database** ou selecione o projeto PostgreSQL dedicado ao NxBarber. Confira as variáveis que o assistente adicionou. Se houver apenas a URL HTTPS da API e chaves do Supabase, adicione também a URI PostgreSQL do **Session pooler** em `DATABASE_URL`. Copie o valor diretamente entre os painéis e substitua o marcador de senha pela senha do banco codificada para URL. [Guia da Hostinger para PostgreSQL](https://www.hostinger.com/support/connecting-a-supabase-database-to-a-hostinger-node-js-application/)
4. Em **Environment Variables**, cadastre cada variável separadamente. O servidor usa a porta fornecida em `PORT` ou, por padrão, a porta `3000`. [Variáveis de ambiente no hPanel](https://www.hostinger.com/support/how-to-add-environment-variables-during-node-js-application-deployment/)

   | Variável | Valor ou finalidade |
   | --- | --- |
   | `NXBARBER_PUBLIC_URL` | Origem HTTPS que os clientes vão acessar, por exemplo `https://agenda.seu-dominio.com`. Usada também nos links de confirmação e retornos do Checkout. |
   | `DATABASE_URL` | URI de conexão iniciada por `postgresql://` ou `postgres://`. O servidor também reconhece `SUPABASE_DB_URL` e `POSTGRES_URL` contendo a URI completa. |
   | `DATABASE_SSL_CA` | Opcional. O aplicativo já inclui a CA pública do Supabase para o Session pooler e a conexão direta. Para usar outra CA, cole o certificado PEM completo. Um valor explícito substitui a seleção automática. |
   | `NXBARBER_DATA_DIR` | `~/nxbarber-data`. O servidor cria a pasta privada da galeria na primeira inicialização. Mantenha esse valor em cada publicação. |
   | `NXBARBER_SMTP_PASSWORD` | Senha da caixa `suporte@nxbarber.com`. Cole o valor diretamente no hPanel. Com essa variável, o servidor autentica nessa caixa e envia por `smtp.hostinger.com` na porta 465 com TLS. |
   | `NXBARBER_SMTP_URL` e `NXBARBER_MAIL_FROM` | Alternativa para outro servidor de e-mail. É usada quando `NXBARBER_SMTP_PASSWORD` está ausente. Aceita `smtps://` ou `smtp://` com STARTTLS. O remetente padrão é `suporte@nxbarber.com`. |
   | `STRIPE_API_KEY` e `STRIPE_WEBHOOK_SECRET` | Chave da conta Stripe e segredo do destino que entrega eventos em `https://SEU-DOMINIO/api/stripe/webhook`. Confira os eventos e as permissões em **Assinaturas NxBarber**. |
   | `NXBARBER_ADMIN_USERNAME`, `NXBARBER_ADMIN_PASSWORD_HASH` e `NXBARBER_ADMIN_TOTP_SECRET` | Usuário, hash da senha e chave do Google Authenticator para habilitar `/administracao`. Veja **Área administrativa**. |
   | `NXBARBER_TRUSTED_PROXIES` | Se a hospedagem confirmar os IPs ou redes dos proxies que encaminham o IP do cliente, informe-os separados por vírgula. Sem essa configuração, clientes atrás do mesmo proxy compartilham os limites de tentativas. |

5. Clique em **Deploy**. Durante a inicialização, a porta já aceita conexões e `/healthz` responde HTTP 503 com `status=starting`. Quando aparecer **NxBarber pronto para receber requisições** no log, abra `https://SEU-DOMINIO/healthz` e confira `{"status":"ok","app":"nxbarber"}`. Abra a página inicial. Com o SMTP configurado, confirme um cadastro de teste, crie uma barbearia e confira a agenda após reiniciar o aplicativo. Ao mudar o domínio, ajuste o destino do webhook na Stripe e confira uma entrega com resposta HTTP `2xx`. Valide também a chegada de um e-mail de confirmação e o domínio do link recebido.

Para testar essa mesma entrada localmente, instale as dependências com `npm ci`, configure as variáveis no ambiente ou em um `.env` local e execute `npm run start:hostinger` com uma pasta de dados exclusiva para o teste.

## Ativar as proteções de produção

- O cadastro, a recuperação de senha e a troca de e-mail usam o SMTP do NxBarber. Confira o remetente `suporte@nxbarber.com` e teste os links com uma conta de teste após o deploy.
- Para confirmar a posse do telefone nas reservas públicas, configure `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_API_KEY_SID` e `TWILIO_API_KEY_SECRET` no ambiente do hPanel e reinicie a aplicação. Use um serviço Twilio Verify com SMS habilitado para o Brasil. A cota global padrão é de 100 solicitações de SMS em 24 horas. Ajuste em `NXBARBER_SMS_DAILY_LIMIT`. Com as três credenciais ausentes, continua disponível o agendamento sem SMS. Uma configuração parcial gera erro no início da aplicação.
- Para separar as credenciais PostgreSQL, aplique a migração com a credencial de proprietário em um terminal privado (`node --env-file-if-exists=.env scripts/migrate-database.mjs`). Depois execute [configure-tenant-rls.sql](scripts/configure-tenant-rls.sql) no SQL Editor do projeto NxBarber. Defina a senha de `nxbarber_backend` por um canal privado (por exemplo, `\password nxbarber_backend` no psql).
- Troque `DATABASE_URL` no hPanel pela conexão do papel `nxbarber_backend`. No pooler Supabase, mantenha o sufixo do projeto no usuário. No mesmo deploy, defina `NXBARBER_RUN_MIGRATIONS=0` e `NXBARBER_TENANT_RLS=1`. Mantenha a credencial de migração fora do ambiente do servidor. Para atualizações futuras, aplique as migrações como proprietário antes de publicar e revise os privilégios das novas tabelas. O servidor verifica a versão e a aplicação de RLS ao iniciar.
- A galeria usa o módulo nativo Sharp. Mantenha a instalação das dependências opcionais habilitada no Linux da Hostinger. As fotos novas são recodificadas antes do armazenamento. Arquivos antigos são higienizados ao serem exibidos e os originais continuam na pasta privada até a exclusão da foto.

## Discloud

O workflow legado valida a construção do pacote. A publicação de produção ocorre pela integração do GitHub com o hPanel. Se a Discloud foi desativada, remova os secrets antigos `NXBARBER_ENV_FILE` e `DISCLOUD_TOKEN` do GitHub e revise as credenciais que também estavam na hospedagem anterior.

## Assinaturas NxBarber

O cadastro da barbearia inicia 14 dias de acesso sem cartão nos planos Starter, Profissional e Business, tanto no mensal quanto no anual. A partir do fim do teste, o painel oferece o Checkout. O acesso ao painel e a novas reservas volta após a Stripe confirmar o pagamento. Cobranças e faturas usam o e-mail da conta proprietária.

1. Na conta Stripe **NxSystems**, em modo de produção, abra **Workbench → API keys → Create restricted key**. Dê permissão de escrita a **Customers**, **Checkout Sessions** e **Customer Portal** e leitura a **Subscriptions** e **Invoices**. Salve a chave `rk_live_…` como `STRIPE_API_KEY`. O código já contém os seis IDs de preço de produção. [Chaves de API da Stripe](https://docs.stripe.com/keys).
2. Em **Workbench → Webhooks**, abra o destino do NxBarber. A URL de produção é `https://nxbarber.com/api/stripe/webhook`, com eventos da própria conta e payload **Snapshot**. Configure o segredo de assinatura desse destino em `STRIPE_WEBHOOK_SECRET` no hPanel. [Configuração de webhooks](https://docs.stripe.com/webhooks).

   - `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`
   - `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`
   - `invoice.created`, `invoice.paid`, `invoice.payment_failed`

3. O **Portal do Cliente** usa o perfil NxBarber de produção para exibir faturas, atualizar o meio de pagamento e cancelar ao fim do período pago. Para usar outro perfil, defina `NXBARBER_STRIPE_PORTAL_CONFIG` com o ID `bpc_…` do mesmo ambiente da chave. Em sandbox, se essa variável estiver ausente, a Stripe usa o perfil padrão da sandbox. [Configuração do Portal do Cliente](https://docs.stripe.com/customer-management/configure-portal).
4. Configure as variáveis de cobrança no hPanel. No Workbench, confira o status HTTP `2xx` de uma entrega ao endpoint. Valide o Checkout e o Portal do Cliente ponta a ponta em um sandbox da Stripe antes de cobrar clientes. Em sandbox, use uma chave `rk_test_…`, o segredo do destino de teste e `NXBARBER_STRIPE_PRICES` com um JSON que mapeie `starter`, `profissional` e `business` para objetos com IDs `monthly` e `annual` da sandbox. [Ambientes de teste da Stripe](https://docs.stripe.com/sandboxes).

Execute `node --test scripts/billing.test.mjs` para verificar os seis pares de plano e periodicidade, incluindo a expiração do teste e a sincronização com eventos simulados da Stripe. Para testar o cadastro e o login em uma instância local com credenciais de sandbox, use `node --env-file-if-exists=.env server/index.mjs --dev --accounts`.

## Área administrativa

O proprietário entra em `/administracao` com usuário e senha e confirma um código de seis dígitos no Google Authenticator.

1. Em um terminal privado no seu computador, na raiz do projeto, execute `node scripts/setup-admin.mjs seu-usuario`. Escolha seu próprio usuário. O comando gera uma nova senha aleatória, seu hash com scrypt e uma chave de autenticação exclusiva. Guarde a senha e uma cópia de recuperação da chave em um gerenciador de senhas.
2. No Google Authenticator, toque em **+ → Inserir uma chave de configuração**. Nome da conta **NxBarber**, tipo **Baseado em tempo**, chave igual ao valor de `NXBARBER_ADMIN_TOTP_SECRET`.
3. No hPanel do NxBarber, cadastre separadamente `NXBARBER_ADMIN_USERNAME`, `NXBARBER_ADMIN_PASSWORD_HASH` e `NXBARBER_ADMIN_TOTP_SECRET` com os valores gerados. Salve e reinicie o aplicativo com a nova versão. Remova a variável antiga `NXBARBER_ADMIN_TOKEN_HASH` após a implantação. Na Discloud, use os mesmos três campos no ambiente de produção.
4. Entre em `/administracao` com o usuário e a senha gerada e confirme o código do aplicativo. A etapa de confirmação expira em cinco minutos ou após cinco tentativas. Depois de confirmado, o código já utilizado não pode abrir outra sessão.
5. Para recuperar o acesso se perder o autenticador e sua cópia de recuperação, repita a configuração em um terminal privado e substitua as três variáveis no hPanel. A troca invalida sessões administrativas anteriores.

Se os logs indicarem que apenas `NXBARBER_ADMIN_PASSWORD_HASH` está inválida, execute `node scripts/setup-admin.mjs --hash-senha` na raiz do projeto. Digite sua senha no terminal privado. Copie a última linha inteira para o valor dessa variável no hPanel e reinicie o aplicativo. O valor contém 32 caracteres hexadecimais, dois-pontos e mais 64 caracteres hexadecimais. O usuário e o Google Authenticator atuais continuam válidos.

Quando o Security Advisor do Supabase apontar permissões de `anon` e `authenticated` sobre `public.rls_auto_enable()`, execute [o SQL de restrição do gatilho](scripts/supabase-restrict-rls-trigger.sql) no SQL Editor do projeto NxBarber como proprietário da função. O script preserva o gatilho e pode ser reaplicado. Em seguida, atualize o Security Advisor.

O painel atualiza a lista de barbearias a cada cinco segundos e registra as ações no histórico administrativo. Pausar ou suspender uma barbearia bloqueia o painel e novas reservas. O controle de cobrança é separado e oferece consulta a faturas, pausa e retomada de cobranças futuras, além de cancelamento ao fim do ciclo ou sua reversão. A troca de plano mantém a periodicidade e aplica o novo preço no próximo ciclo.

Para executar ações de cobrança a partir do painel, a chave restrita da Stripe precisa de **Subscriptions: Write** e **Invoices: Read**. O restante das permissões da integração permanece conforme a seção de cobrança. [Permissões das chaves da Stripe](https://docs.stripe.com/keys#limit-access).

A exclusão permanente exige confirmar o endereço da barbearia e encerrar suas assinaturas pendentes na Stripe. Ela remove os cadastros e arquivos da barbearia no NxBarber. A conta de login do proprietário e o histórico financeiro mantido pela Stripe são preservados.

Execute `node --test scripts/billing.test.mjs scripts/admin.test.mjs` para verificar permissões, cobrança, restrições de acesso e exclusão com dados de teste.

O CPF e o nome completo do responsável ficam disponíveis no cadastro autenticado da barbearia e nos detalhes da área administrativa. Ao fim do teste grátis, a aba **Configurações** oferece o Checkout da Stripe para escolher a forma de pagamento e confirmar a assinatura. A data de fim do teste é exibida para consulta.

Em **Ajustar próxima cobrança**, o cancelamento pode ser programado até a próxima renovação. Um desconto adia e reduz apenas a próxima fatura de renovação elegível. Para habilitar descontos, inclua `invoice.created` no destino de webhook do NxBarber, habilite **Invoices: Write** e **Coupons: Write** na chave restrita e defina `NXBARBER_RENEWAL_DISCOUNTS=1`. O painel mostra quando a fatura ainda aguarda o evento da Stripe e quando o ajuste foi aplicado. [Finalização programada de faturas](https://docs.stripe.com/invoicing/scheduled-finalization).
