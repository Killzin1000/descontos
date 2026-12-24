export type OfferStatus = 'pending' | 'approved' | 'sent' | 'rejected' | 'failed';

export interface RawProduct {
  externalId: string;
  title: string;
  price: number;
  originalPrice: number | null;
  discountPercent: number;
  permalink: string;
  thumbnail: string | null;
  condition: string;
  freeShipping: boolean;
  installmentsText: string | null;
  keyword: string;
  source: 'ml_api' | 'ml_web';
}

export interface OfferRecord extends RawProduct {
  id: number;
  affiliateUrl: string | null;
  copyText: string | null;
  score: number;
  status: OfferStatus;
  createdAt: string;
  sentAt: string | null;
  errorMessage: string | null;
}

export interface DispatchResult {
  success: boolean;
  dryRun: boolean;
  messageId?: string;
  error?: string;
}
