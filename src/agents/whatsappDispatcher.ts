import { config } from '../config.js';
import { db } from '../db/database.js';
import type { DispatchResult, OfferRecord } from '../types.js';

export function canDispatchNow(): { allowed: boolean; reason?: string } {
  const now = new Date();
  const hour = now.getHours();

  if (hour < config.sendWindowStart || hour >= config.sendWindowEnd) {
    return {
      allowed: false,
      reason: `Fora da janela de envio (${config.sendWindowStart}h-${config.sendWindowEnd}h). Agora: ${hour}h.`,
    };
  }

  const sentToday = db.countSentToday();
  if (sentToday >= config.maxDailyMessages) {
    return {
      allowed: false,
      reason: `Limite diário atingido (${sentToday}/${config.maxDailyMessages}).`,
    };
  }

  const lastSent = db.getLastSentAt();
  if (lastSent) {
    const elapsedMinutes = (now.getTime() - lastSent.getTime()) / 60000;
    if (elapsedMinutes < config.minDelayMinutes) {
      const waitMin = Math.ceil(config.minDelayMinutes - elapsedMinutes);
      return {
        allowed: false,
        reason: `Respeitando intervalo anti-ban. Aguarde ~${waitMin} min para o próximo disparo.`,
      };
    }
  }

  return { allowed: true };
}

interface EvolutionSendResponse {
  key?: { id?: string };
}

export async function dispatchToWhatsApp(
  offer: OfferRecord,
  copyText: string,
): Promise<DispatchResult> {
  const target = config.evolution.targetId || 'DRY_RUN_GROUP';

  if (config.dryRun) {
    console.log('\n================ [SIMULAÇÃO WHATSAPP - DRY RUN] ================');
    console.log(`Destino: ${target}`);
    console.log(`Imagem:  ${offer.thumbnail || '(sem imagem)'}`);
    console.log('----------------------------------------------------------------');
    console.log(copyText);
    console.log('================================================================\n');
    return { success: true, dryRun: true, messageId: `dry_${Date.now()}` };
  }

  if (!config.evolution.apiKey || !config.evolution.targetId) {
    return {
      success: false,
      dryRun: false,
      error: 'Configure EVOLUTION_API_KEY e WHATSAPP_TARGET_ID no .env antes de desativar DRY_RUN.',
    };
  }

  const headers = {
    'Content-Type': 'application/json',
    apikey: config.evolution.apiKey,
  };

  try {
    let url: string;
    let payload: Record<string, unknown>;

    if (offer.thumbnail) {
      url = `${config.evolution.apiUrl}/message/sendMedia/${config.evolution.instanceName}`;
      payload = {
        number: config.evolution.targetId,
        mediatype: 'image',
        caption: copyText,
        media: offer.thumbnail,
      };
    } else {
      url = `${config.evolution.apiUrl}/message/sendText/${config.evolution.instanceName}`;
      payload = {
        number: config.evolution.targetId,
        text: copyText,
      };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text();
      return {
        success: false,
        dryRun: false,
        error: `Evolution API ${res.status}: ${text.slice(0, 220)}`,
      };
    }

    const data = (await res.json()) as EvolutionSendResponse;
    return {
      success: true,
      dryRun: false,
      messageId: data.key?.id,
    };
  } catch (err) {
    return {
      success: false,
      dryRun: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
