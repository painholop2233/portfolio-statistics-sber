export type TransactionType =
  | 'buy'
  | 'sell'
  | 'dividend'
  | 'coupon'
  | 'variation_margin'
  | 'commission'
  | 'tax'
  | 'deposit'
  | 'withdrawal';

export type AssetClass =
  | 'Акции'
  | 'ETF / Фонды'
  | 'Облигации'
  | 'Фьючерсы'
  | 'Валюта'
  | 'Другое';

export type CurrencyCode = 'RUB' | 'USD' | 'EUR' | 'CNY' | 'HKD' | string;

export interface ParsedTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  ticker: string;
  name: string;
  isin?: string;
  assetClass: AssetClass;
  type: TransactionType;
  quantity: number;
  price: number;
  amount: number; // absolute cash value in native currency (or signed for variation_margin)
  commission: number;
  tax: number;
  currency: CurrencyCode;
  marketPrice?: number;
  notes?: string;
}

export interface ColumnMapping {
  date: number | null;
  ticker: number | null;
  name: number | null;
  type: number | null;
  quantity: number | null;
  price: number | null;
  amount: number | null;
  commission: number | null;
  tax: number | null;
  currency: number | null;
  assetClass: number | null;
  marketPrice: number | null;
}

export interface RawParsedSheet {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rows: string[][];
  detectedBroker: string;
  suggestedMapping: ColumnMapping;
  confidence: 'high' | 'medium' | 'low';
  preExtractedTransactions?: ParsedTransaction[];
  preExtractedMarketPrices?: Record<string, number>;
  preExtractedCashReconciliation?: Record<string, number>;
  parseSummary?: {
    mode: 'sberbank' | 'ibkr' | 'table';
    tradesCount: number;
    cashFlowsCount: number;
    positionsCount: number;
    openingPositionsCount: number;
    reportEndDate?: string;
  };
}

export interface PortfolioReport {
  id: string;
  name: string;
  broker: string;
  baseCurrency: CurrencyCode;
  importedAt: string;
  transactions: ParsedTransaction[];
  customPrices: Record<string, number>; // ticker -> current market price in instrument's native currency
  fxRates: Record<string, number>; // currency -> rate to baseCurrency
  cashReconciliation?: Record<string, number>; // optional per-currency cash offset to match broker statement ending cash
}

export interface InstrumentMetrics {
  ticker: string;
  name: string;
  assetClass: AssetClass;
  currency: CurrencyCode;
  quantity: number; // currently held
  avgBuyPrice: number; // FIFO remaining cost basis per share (native currency)
  currentPrice: number; // current or last trade price (native currency)
  priceSource: 'manual' | 'report' | 'last_trade';
  costBasisNative: number;
  marketValueNative: number;
  marketValueBase: number;
  costBasisBase: number;
  unrealizedPnlBase: number;
  realizedPnlBase: number;
  dividendsBase: number; // dividends + coupons
  commissionsBase: number;
  taxesBase: number;
  totalReturnBase: number; // unrealized + realized + dividends - commissions - taxes
  totalInvestedBase: number; // total buy capital deployed historically
  returnPct: number; // totalReturn / totalInvested * 100 (or cost basis / account capital)
  unrealizedPct: number;
  weightPct: number;
  tradeCount: number;
  firstTradeDate: string;
  lastTradeDate: string;
  sourceTickers?: string[];
  priceTargetTicker?: string | null;
  monthlySeries: { month: string; cumulativeReturnBase: number; cumulativeReturnPct: number }[];
}

export interface PortfolioTimelinePoint {
  date: string;
  label: string;
  investedCapital: number;
  portfolioValue: number;
  totalPnl: number;
  returnPct: number;
  dividendsCumulative: number;
}

export interface PortfolioSummary {
  baseCurrency: CurrencyCode;
  totalMarketValue: number;
  totalAccountValue: number;
  cashBalance: number;
  cashByCurrency: { currency: CurrencyCode; balance: number; balanceBase: number }[];
  hasCashTracking: boolean;
  totalCostBasis: number;
  totalUnrealizedPnl: number;
  totalRealizedPnl: number;
  totalVariationMargin: number;
  totalDividends: number;
  totalCommissions: number;
  totalTaxes: number;
  totalNetReturn: number;
  totalReturnPct: number;
  netCashFlowInvested: number;
  openPositionsCount: number;
  closedPositionsCount: number;
  instruments: InstrumentMetrics[];
  timeline: PortfolioTimelinePoint[];
  allocationByClass: { label: string; value: number; pct: number }[];
  allocationByCurrency: { label: string; value: number; pct: number }[];
}
