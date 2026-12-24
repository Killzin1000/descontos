# Grupo de Descontos Bot (Mercado Livre → WhatsApp)

Sistema multi-agente em **Node.js + TypeScript** para:
1. **Agente Caçador** (`src/agents/mercadoLivreHunter.ts`): busca ofertas no Mercado Livre (API oficial OAuth + fallback de leitura pública), filtra preço/desconto e evita duplicatas.
2. **Agente Redator** (`src/agents/copywriter.ts`): escreve mensagens humanizadas e variadas com **Gemini API** (ou templates locais humanizados quando sem chave).
3. **Agente Disparador** (`src/agents/whatsappDispatcher.ts`): envia imagem + copy + link no grupo do WhatsApp via **Evolution API v2** com proteções anti-ban (janela de horário, limite diário e intervalo mínimo).

## Estrutura

```text
├── docker-compose.yml              # Evolution API v2 + Postgres + Redis
├── .env.example                    # Modelo de configuração
├── src/
│   ├── config.ts                   # Carrega variáveis de ambiente
│   ├── types.ts                    # Tipos compartilhados
│   ├── db/database.ts              # SQLite nativo (node:sqlite) em data/ofertas.db
│   ├── agents/
│   │   ├── mercadoLivreHunter.ts   # Busca, filtro, pontuação e tag de afiliado
│   │   ├── copywriter.ts           # Copy humanizada (Gemini + fallback local)
│   │   └── whatsappDispatcher.ts   # Envio WhatsApp + anti-ban + DRY_RUN
│   ├── orchestrator.ts             # Coordena os agentes
│   └── index.ts                    # CLI (hunt, dispatch, cycle, status, cron)
```

## Como rodar

### 1. Instalar dependências e configurar
```powershell
npm install
Copy-Item .env.example .env
```

Por padrão, `DRY_RUN=true` está ativo — tudo roda em **simulação no terminal** sem enviar mensagens reais.

### 2. Testar os comandos
```powershell
npm run status      # Ver fila e configuração
npm run hunt        # Buscar ofertas no Mercado Livre
npm run dispatch    # Redigir e enviar (ou simular) 1 oferta aprovada
npm run cycle       # Rodar caça + disparo
npm run cron        # Rodar automaticamente no agendamento do .env
```

### 3. Configurar API do Mercado Livre (OAuth)
A busca pública do Mercado Livre (`api.mercadolibre.com/sites/MLB/search`) exige token OAuth (`403 Forbidden` sem autenticação).

1. Acesse https://developers.mercadolivre.com.br e crie uma aplicação.
2. Preencha no `.env`:
   - `ML_ACCESS_TOKEN` (ou `ML_CLIENT_ID`, `ML_CLIENT_SECRET` e `ML_REFRESH_TOKEN` para renovação automática).
   - `ML_AFFILIATE_TAG` (opcional, se quiser anexar sua tag de afiliado ao link).

### 4. Configurar copy humanizada com IA (opcional)
Gere uma chave em https://aistudio.google.com/apikey e coloque em `GEMINI_API_KEY` no `.env`.
Sem ela, o bot usa automaticamente os templates humanizados locais.

### 5. Subir o WhatsApp (Evolution API v2)
```powershell
docker compose up -d
```
Depois:
1. Crie uma instância chamada `grupo_descontos` (ou o nome em `EVOLUTION_INSTANCE_NAME`).
2. Escaneie o QR Code com um número de WhatsApp dedicado.
3. Pegue o ID do seu grupo (`...@g.us`) e coloque em `WHATSAPP_TARGET_ID` no `.env`.
4. Mude `DRY_RUN=false` quando estiver pronto para envios reais.
