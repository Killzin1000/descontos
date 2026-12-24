import { config } from '../config.js';
import type { OfferRecord } from '../types.js';

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pickRandom<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

function buildFallbackCopy(offer: OfferRecord): string {
  const link = offer.affiliateUrl || offer.permalink;
  const priceText = `R$ ${formatBRL(offer.price)}`;

  const hooks = [
    'Gente, olha esse achado que acabou de aparecer aqui 👇',
    'Passando rápido pra deixar esse precinho bom pra vocês 🔥',
    'Quem tava esperando baixar o preço, chegou a hora:',
    'Acabei de garimpar essa oferta e achei que vale muito a pena:',
    'Olha o valor que saiu isso aqui hoje 👀',
    'Promo boa merece aparecer por aqui antes que acabe:',
  ];

  const ctas = [
    'Dá uma conferida antes que o preço vire:',
    'Se curtir, já garante o seu por aqui:',
    'Link direto da oferta:',
    'Corre ver enquanto ainda tá valendo:',
  ];

  const lines: string[] = [pickRandom(hooks), '', `*${offer.title}*`];

  if (offer.originalPrice && offer.originalPrice > offer.price) {
    lines.push(`~De R$ ${formatBRL(offer.originalPrice)}~`);
  }

  if (offer.discountPercent >= 1) {
    lines.push(`💰 *Por ${priceText}* (${Math.round(offer.discountPercent)}% OFF)`);
  } else {
    lines.push(`💰 *Por ${priceText}*`);
  }

  if (offer.installmentsText) {
    lines.push(`💳 ${offer.installmentsText}`);
  }

  if (offer.freeShipping) {
    lines.push('🚚 Frete grátis');
  }

  lines.push('', pickRandom(ctas), link);

  return lines.join('\n');
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

async function generateWithGemini(offer: OfferRecord): Promise<string | null> {
  const link = offer.affiliateUrl || offer.permalink;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.model}:generateContent?key=${config.gemini.apiKey}`;

  const prompt = [
    'Você é o administrador humano e simpático de um grupo brasileiro de descontos no WhatsApp.',
    'Escreva UMA mensagem curta, natural, direta e humanizada (sem parecer robô nem anúncio forçado) divulgando o produto abaixo.',
    'Regras:',
    '- Use português brasileiro natural (ex: "gente", "olha esse achado", "tá num preço bom").',
    '- Destaque o preço atual com *negrito* do WhatsApp.',
    '- Se houver preço antigo, mostre riscado (~De R$ ...~) e o desconto.',
    '- Não invente informações que não estão nos dados.',
    '- Máximo 2 ou 3 emojis discretos.',
    '- Inclua o link exatamente como fornecido no final.',
    '- Responda APENAS com o texto pronto da mensagem.',
    '',
    `Produto: ${offer.title}`,
    `Preço atual: R$ ${formatBRL(offer.price)}`,
    offer.originalPrice ? `Preço antigo: R$ ${formatBRL(offer.originalPrice)}` : '',
    offer.discountPercent > 0 ? `Desconto: ${Math.round(offer.discountPercent)}%` : '',
    offer.installmentsText ? `Parcelamento: ${offer.installmentsText}` : '',
    `Frete grátis: ${offer.freeShipping ? 'Sim' : 'Não confirmado'}`,
    `Link: ${link}`,
  ]
    .filter(Boolean)
    .join('\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.85,
        maxOutputTokens: 320,
      },
    }),
  });

  if (!res.ok) {
    console.warn(`[Copywriter] Gemini retornou ${res.status}, usando template humanizado local.`);
    return null;
  }

  const data = (await res.json()) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) return null;

  return text.includes(link) ? text : `${text}\n\n${link}`;
}

export async function writeHumanizedCopy(offer: OfferRecord): Promise<string> {
  if (config.gemini.apiKey) {
    try {
      const aiText = await generateWithGemini(offer);
      if (aiText) return aiText;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Copywriter] Erro ao chamar Gemini (${msg}), usando fallback local.`);
    }
  }

  return buildFallbackCopy(offer);
}
