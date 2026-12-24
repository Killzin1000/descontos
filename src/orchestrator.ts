import { writeHumanizedCopy } from './agents/copywriter.js';
import { runHunter } from './agents/mercadoLivreHunter.js';
import { canDispatchNow, dispatchToWhatsApp } from './agents/whatsappDispatcher.js';
import { config } from './config.js';
import { db } from './db/database.js';

export async function runHuntStep(): Promise<void> {
  console.log('\n[Orchestrator] Iniciando Agente Caçador (Mercado Livre)...');
  const summary = await runHunter();
  console.log(
    `[Orchestrator] Caça finalizada | encontrados: ${summary.fetched} | novos salvos: ${summary.accepted} | duplicados: ${summary.skippedDuplicate} | filtrados: ${summary.skippedFilter} | erros: ${summary.errors.length}`,
  );
}

export async function runDispatchStep(force = false): Promise<void> {
  console.log('\n[Orchestrator] Iniciando Agente Redator + Disparador (WhatsApp)...');

  if (!force) {
    const check = canDispatchNow();
    if (!check.allowed) {
      console.log(`[Orchestrator] Disparo adiado: ${check.reason}`);
      return;
    }
  }

  const offer = db.getNextToDispatch();
  if (!offer) {
    console.log('[Orchestrator] Nenhuma oferta aprovada na fila para enviar.');
    return;
  }

  const copyText = offer.copyText || (await writeHumanizedCopy(offer));
  db.updateCopy(offer.id, copyText);

  const result = await dispatchToWhatsApp(offer, copyText);
  const target = config.evolution.targetId || 'DRY_RUN_GROUP';

  if (result.success) {
    db.markSent(offer.id, target, result.dryRun, result.messageId);
    console.log(
      `[Orchestrator] Oferta #${offer.id} marcada como enviada (${result.dryRun ? 'SIMULAÇÃO' : 'REAL'}).`,
    );
  } else {
    db.markFailed(offer.id, target, result.dryRun, result.error || 'Erro desconhecido');
    console.error(`[Orchestrator] Falha ao enviar oferta #${offer.id}: ${result.error}`);
  }
}

export async function runFullCycle(): Promise<void> {
  await runHuntStep();
  await runDispatchStep();
}

export function printStatus(): void {
  const stats = db.getStats();
  const sentToday = db.countSentToday();
  const recent = db.listRecent(5);

  console.log('\n=== STATUS DO BOT DE DESCONTOS ===');
  console.log(`Modo: ${config.dryRun ? 'SIMULAÇÃO (DRY_RUN=true)' : 'PRODUÇÃO (envio real)'}`);
  console.log(`Auto-aprovação: ${config.autoApprove ? 'ON' : 'OFF (revisão manual)'}`);
  console.log(`Palavras-chave: ${config.searchKeywords.join(', ')}`);
  console.log(`Enviados hoje: ${sentToday}/${config.maxDailyMessages}`);
  console.log(
    `Fila -> pendentes: ${stats.pending} | aprovadas: ${stats.approved} | enviadas: ${stats.sent} | falhas: ${stats.failed}`,
  );

  if (recent.length > 0) {
    console.log('\nÚltimas ofertas registradas:');
    for (const o of recent) {
      console.log(
        `  #${o.id} [${o.status}] R$ ${o.price.toFixed(2)} (${Math.round(o.discountPercent)}% OFF) - ${o.title.slice(0, 60)}`,
      );
    }
  }
  console.log('');
}
