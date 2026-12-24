import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import type { OfferRecord, OfferStatus, RawProduct } from '../types.js';

interface OfferRow {
  id: number;
  external_id: string;
  title: string;
  price: number;
  original_price: number | null;
  discount_percent: number;
  permalink: string;
  affiliate_url: string | null;
  thumbnail: string | null;
  condition: string;
  free_shipping: number;
  installments_text: string | null;
  keyword: string;
  source: 'ml_api' | 'ml_web';
  copy_text: string | null;
  score: number;
  status: OfferStatus;
  created_at: string;
  sent_at: string | null;
  error_message: string | null;
}

function mapRow(row: OfferRow): OfferRecord {
  return {
    id: row.id,
    externalId: row.external_id,
    title: row.title,
    price: row.price,
    originalPrice: row.original_price,
    discountPercent: row.discount_percent,
    permalink: row.permalink,
    affiliateUrl: row.affiliate_url,
    thumbnail: row.thumbnail,
    condition: row.condition,
    freeShipping: row.free_shipping === 1,
    installmentsText: row.installments_text,
    keyword: row.keyword,
    source: row.source,
    copyText: row.copy_text,
    score: row.score,
    status: row.status,
    createdAt: row.created_at,
    sentAt: row.sent_at,
    errorMessage: row.error_message,
  };
}

class OfferDatabase {
  private db: DatabaseSync;

  constructor(dbFile: string) {
    const absPath = path.resolve(process.cwd(), dbFile);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    this.db = new DatabaseSync(absPath);
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS offers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        external_id TEXT NOT NULL,
        title TEXT NOT NULL,
        price REAL NOT NULL,
        original_price REAL,
        discount_percent REAL NOT NULL DEFAULT 0,
        permalink TEXT NOT NULL,
        affiliate_url TEXT,
        thumbnail TEXT,
        condition TEXT NOT NULL DEFAULT 'new',
        free_shipping INTEGER NOT NULL DEFAULT 0,
        installments_text TEXT,
        keyword TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'ml_api',
        copy_text TEXT,
        score REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        sent_at TEXT,
        error_message TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_offers_external_id ON offers (external_id);
      CREATE INDEX IF NOT EXISTS idx_offers_status_score ON offers (status, score DESC);
      CREATE INDEX IF NOT EXISTS idx_offers_sent_at ON offers (sent_at);

      CREATE TABLE IF NOT EXISTS dispatch_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        offer_id INTEGER NOT NULL,
        target_id TEXT,
        dry_run INTEGER NOT NULL DEFAULT 1,
        success INTEGER NOT NULL,
        message_id TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (offer_id) REFERENCES offers (id)
      );
    `);
  }

  wasRecentlySeen(externalId: string, days: number): boolean {
    const stmt = this.db.prepare(`
      SELECT id FROM offers
      WHERE external_id = ?
        AND datetime(created_at) >= datetime('now', ?)
      LIMIT 1
    `);
    const row = stmt.get(externalId, `-${Math.max(1, days)} days`);
    return Boolean(row);
  }

  insertOffer(
    product: RawProduct,
    score: number,
    status: OfferStatus,
    affiliateUrl: string | null,
  ): number {
    const stmt = this.db.prepare(`
      INSERT INTO offers (
        external_id, title, price, original_price, discount_percent,
        permalink, affiliate_url, thumbnail, condition, free_shipping,
        installments_text, keyword, source, score, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      product.externalId,
      product.title,
      product.price,
      product.originalPrice,
      product.discountPercent,
      product.permalink,
      affiliateUrl,
      product.thumbnail,
      product.condition,
      product.freeShipping ? 1 : 0,
      product.installmentsText,
      product.keyword,
      product.source,
      score,
      status,
    );

    return Number(result.lastInsertRowid);
  }

  getNextToDispatch(): OfferRecord | null {
    const stmt = this.db.prepare(`
      SELECT * FROM offers
      WHERE status = 'approved'
      ORDER BY score DESC, id ASC
      LIMIT 1
    `);
    const row = stmt.get() as unknown as OfferRow | undefined;
    return row ? mapRow(row) : null;
  }

  updateCopy(id: number, copyText: string): void {
    const stmt = this.db.prepare(`UPDATE offers SET copy_text = ? WHERE id = ?`);
    stmt.run(copyText, id);
  }

  markSent(id: number, targetId: string, dryRun: boolean, messageId?: string): void {
    const updateOffer = this.db.prepare(`
      UPDATE offers
      SET status = 'sent', sent_at = datetime('now'), error_message = NULL
      WHERE id = ?
    `);
    updateOffer.run(id);

    const log = this.db.prepare(`
      INSERT INTO dispatch_logs (offer_id, target_id, dry_run, success, message_id)
      VALUES (?, ?, ?, 1, ?)
    `);
    log.run(id, targetId || 'DRY_RUN', dryRun ? 1 : 0, messageId ?? null);
  }

  markFailed(id: number, targetId: string, dryRun: boolean, error: string): void {
    const updateOffer = this.db.prepare(`
      UPDATE offers
      SET status = 'failed', error_message = ?
      WHERE id = ?
    `);
    updateOffer.run(error, id);

    const log = this.db.prepare(`
      INSERT INTO dispatch_logs (offer_id, target_id, dry_run, success, error_message)
      VALUES (?, ?, ?, 0, ?)
    `);
    log.run(id, targetId || 'UNKNOWN', dryRun ? 1 : 0, error);
  }

  countSentToday(): number {
    const stmt = this.db.prepare(`
      SELECT COUNT(*) as total FROM offers
      WHERE status = 'sent'
        AND date(sent_at) = date('now')
    `);
    const row = stmt.get() as { total: number } | undefined;
    return row?.total ?? 0;
  }

  getLastSentAt(): Date | null {
    const stmt = this.db.prepare(`
      SELECT sent_at FROM offers
      WHERE status = 'sent' AND sent_at IS NOT NULL
      ORDER BY sent_at DESC
      LIMIT 1
    `);
    const row = stmt.get() as { sent_at: string } | undefined;
    if (!row?.sent_at) return null;
    // SQLite datetime('now') é UTC no formato 'YYYY-MM-DD HH:MM:SS'
    return new Date(`${row.sent_at.replace(' ', 'T')}Z`);
  }

  getStats(): Record<string, number> {
    const stmt = this.db.prepare(`
      SELECT status, COUNT(*) as total FROM offers GROUP BY status
    `);
    const rows = stmt.all() as Array<{ status: string; total: number }>;
    const stats: Record<string, number> = {
      pending: 0,
      approved: 0,
      sent: 0,
      rejected: 0,
      failed: 0,
    };
    for (const row of rows) {
      stats[row.status] = row.total;
    }
    return stats;
  }

  listRecent(limit = 10): OfferRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM offers ORDER BY id DESC LIMIT ?
    `);
    const rows = stmt.all(limit) as unknown as OfferRow[];
    return rows.map(mapRow);
  }
}

export const db = new OfferDatabase(config.dbPath);
