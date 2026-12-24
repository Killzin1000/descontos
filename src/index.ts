import cron from 'node-cron';
import { config } from './config.js';
import { printStatus, runDispatchStep, runFullCycle, runHuntStep } from './orchestrator.js';

const command = process.argv[2] || 'cycle';
const forceFlag = process.argv.includes('--force');

async function main(): Promise<void> {
  switch (command) {
    case 'hunt':
      await runHuntStep();
      break;

    case 'dispatch':
      await runDispatchStep(forceFlag);
      break;

    case 'cycle':
      await runFullCycle();
      break;

    case 'status':
      printStatus();
      break;

    case 'cron':
      console.log(`[Cron] Agendador ativo: "${config.cronSchedule}" (Ctrl+C para sair)`);
      console.log(`[Cron] Modo: ${config.dryRun ? 'DRY_RUN (simulação)' : 'PRODUÇÃO'}`);
      await runFullCycle();
      cron.schedule(config.cronSchedule, () => {
        void runFullCycle().catch((err) => {
          console.error('[Cron] Erro no ciclo:', err);
        });
      });
      break;

    default:
      console.log('Comandos disponíveis:');
      console.log('  npm run hunt              -> Busca novas ofertas no Mercado Livre');
      console.log('  npm run dispatch          -> Redige e envia 1 oferta aprovada (respeita anti-ban)');
      console.log('  npm run dispatch -- --force -> Força o envio imediato de teste');
      console.log('  npm run cycle             -> Roda caça + envio');
      console.log('  npm run status            -> Mostra fila, estatísticas e últimas ofertas');
      console.log('  npm run cron              -> Mantém o bot rodando automaticamente');
      break;
  }
}

main().catch((err) => {
  console.error('[Fatal]', err);
  process.exit(1);
});
