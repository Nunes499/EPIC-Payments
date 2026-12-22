# Pay by Link BETA

## Desenvolvimento local

A partir da raiz do projeto, no ambiente virtual, instalar as dependências do backend e executar
`python -B backend/scripts/iniciar_painel_local.py`. O painel local usa os dois contentores
isolados de teste já configurados e não envia SMS por defeito. O histórico local fica no perfil
do Windows, separado do histórico partilhado. A opção local `--sms-real` permite pedidos reais
após confirmação visual por um administrador local. Não a usar nos testes de interface.

## Serviço partilhado

1. Instalar as dependências de backend/requirements.txt na imagem do backend.
2. Rever e executar uma vez backend/scripts/pay_by_link_schema.sql na base PostgreSQL de destino,
   primeiro em testes. Cria apenas a tabela epic_sms_links e o índice dos pedidos recentes.
   Não importa dados dos computadores e não altera as referências Multibanco existentes.
3. No Worker do backend configurar EPIC_LINK_MODE com preview para validação sem envio.
   Sem a variável, a funcionalidade fica desativada. EPIC_LINK_USERS=all inclui todos os
   administradores e colaboradores ativos, atuais e futuros. Para restringir o acesso,
   usar uma lista de IDs de colaboradores separados por vírgulas ou deixar a variável
   vazia para permitir apenas administradores.
   O backend revalida sessão, conta ativa e permissão em cada pedido.
4. Publicar o backend de teste e o frontend de teste. Confirmar o calendário, a revisão,
   o cancelamento e as permissões. Para um ensaio com duas sessões e histórico comum,
   usar um fornecedor simulado no ambiente de integração. O modo preview não cria registos.
5. Apenas após aprovação para produção, definir EPIC_LINK_MODE como live no serviço de destino
   com credenciais EasyPay válidas e autorização de criação. Garantir que o contentor reinicia
   com a configuração nova. Para suspender, repor off e reiniciar o serviço.

Em live, o serviço guarda a confirmação durante três minutos vinculada à sessão e ao resumo
dos dados. As revisões expiradas são limpas na preparação seguinte. O histórico apresenta
os últimos dez links criados na mesma conta. São armazenados o nome, o número de sócio,
o telefone mascarado, o colaborador, a operação, os métodos, a validade e o valor.
A resposta de criação não confirma entrega ou pagamento. Em caso de resultado incerto,
consultar a EasyPay pela chave da operação e reconciliar antes de repetir. A reserva por
conta, sócio, valor e validade permanece bloqueada em caso de dúvida. Não há repetição automática.
