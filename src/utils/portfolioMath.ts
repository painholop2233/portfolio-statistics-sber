import type {
  CurrencyCode,
  InstrumentMetrics,
  ParsedTransaction,
  PortfolioReport,
  PortfolioSummary,
  PortfolioTimelinePoint,
} from '../types/portfolio';
import { formatMonthRu } from './formatters';
import { extractBaseFuturesTicker } from './sberParser';

export const DEFAULT_FX_TO_RUB: Record<string, number> = {
  RUB: 1,
  USD: 98.5,
  EUR: 105.2,
  CNY: 13.6,
  HKD: 12.6,
};

export function getDefaultFxRates(baseCurrency: CurrencyCode): Record<string, number> {
  const baseInRub = DEFAULT_FX_TO_RUB[baseCurrency] ?? 1;
  const rates: Record<string, number> = {};
  for (const [curr, rubRate] of Object.entries(DEFAULT_FX_TO_RUB)) {
    rates[curr] = Number((rubRate / baseInRub).toFixed(4));
  }
  rates[baseCurrency] = 1;
  return rates;
}

interface FifoLot {
  qty: number;
  unitPrice: number;
  date: string;
}

interface PositionFifoState {
  longLots: FifoLot[];
  shortLots: FifoLot[];
  realizedPnl: number;
  peakExposure: number;
  lastTradePrice: number;
}

function applyFifoTrade(
  state: PositionFifoState,
  type: 'buy' | 'sell',
  qty: number,
  price: number,
  date: string
) {
  if (price > 0) state.lastTradePrice = price;
  if (qty <= 0) return;

  let rem = qty;
  if (type === 'buy') {
    // First close any existing short lots
    while (rem > 1e-8 && state.shortLots.length > 0) {
      const head = state.shortLots[0];
      const matched = Math.min(head.qty, rem);
      state.realizedPnl += (head.unitPrice - price) * matched;
      head.qty -= matched;
      rem -= matched;
      if (head.qty <= 1e-8) state.shortLots.shift();
    }
    if (rem > 1e-8) {
      state.longLots.push({ qty: rem, unitPrice: price, date });
    }
  } else {
    // First close any existing long lots
    while (rem > 1e-8 && state.longLots.length > 0) {
      const head = state.longLots[0];
      const matched = Math.min(head.qty, rem);
      state.realizedPnl += (price - head.unitPrice) * matched;
      head.qty -= matched;
      rem -= matched;
      if (head.qty <= 1e-8) state.longLots.shift();
    }
    if (rem > 1e-8) {
      state.shortLots.push({ qty: rem, unitPrice: price, date });
    }
  }

  const longCost = state.longLots.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const shortCost = state.shortLots.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  state.peakExposure = Math.max(state.peakExposure, longCost, shortCost);
}

function computePositionSnapshot(state: PositionFifoState, currentPrice: number) {
  const longQty = state.longLots.reduce((s, l) => s + l.qty, 0);
  const shortQty = state.shortLots.reduce((s, l) => s + l.qty, 0);
  const netQty = longQty - shortQty;

  const longCost = state.longLots.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const shortProceeds = state.shortLots.reduce((s, l) => s + l.qty * l.unitPrice, 0);

  let avgBuyPrice = 0;
  let costBasisNative = 0;
  let unrealizedPnlNative = 0;

  if (longQty > 1e-8) {
    costBasisNative = longCost;
    avgBuyPrice = longCost / longQty;
    unrealizedPnlNative = longQty * currentPrice - longCost;
  } else if (shortQty > 1e-8) {
    costBasisNative = shortProceeds;
    avgBuyPrice = shortProceeds / shortQty;
    unrealizedPnlNative = shortProceeds - shortQty * currentPrice;
  }

  return {
    netQty,
    avgBuyPrice,
    costBasisNative,
    unrealizedPnlNative,
  };
}

function isOpeningTx(tx: ParsedTransaction): boolean {
  return (
    tx.id.startsWith('sb_open_') ||
    tx.notes === 'Входящий остаток на начало периода'
  );
}

export interface PortfolioSummaryOptions {
  groupFuturesByBase?: boolean;
}

function stripFuturesExpiryFromName(name: string): string {
  return name
    .replace(/\s*\(\d{1,2}\.\d{2,4}\)\s*$/g, '')
    .replace(/\s+\d{1,2}\.\d{2,4}\s*$/g, '')
    .trim();
}

export function computePortfolioSummary(
  report: PortfolioReport,
  options?: PortfolioSummaryOptions
): PortfolioSummary {
  const baseCurrency = report.baseCurrency;
  const fxRates = { ...getDefaultFxRates(baseCurrency), ...report.fxRates, [baseCurrency]: 1 };
  const getFx = (curr: string): number => fxRates[curr] ?? 1;

  const sortedTx = [...report.transactions].sort((a, b) => a.date.localeCompare(b.date));
  const cashFlowTx = sortedTx.filter((t) => t.type === 'deposit' || t.type === 'withdrawal');
  const assetTx = sortedTx.filter((t) => t.type !== 'deposit' && t.type !== 'withdrawal');

  const reconEntries = Object.entries(report.cashReconciliation ?? {}).filter(
    ([, v]) => Number.isFinite(v) && Math.abs(v) > 1e-6
  );
  const hasCashTracking = cashFlowTx.length > 0 || reconEntries.length > 0;
  let netDepositsBase = 0;
  for (const tx of cashFlowTx) {
    const fx = getFx(tx.currency);
    if (tx.type === 'deposit') netDepositsBase += tx.amount * fx;
    else netDepositsBase -= tx.amount * fx;
  }

  let openingNonFuturesCostBase = 0;
  for (const tx of assetTx) {
    if (isOpeningTx(tx) && tx.assetClass !== 'Фьючерсы' && tx.type === 'buy') {
      const fx = getFx(tx.currency);
      openingNonFuturesCostBase += (tx.amount || tx.quantity * tx.price) * fx;
    }
  }
  const accountCapitalBase = hasCashTracking
    ? Math.max(0, netDepositsBase + openingNonFuturesCostBase)
    : 0;

  let accountCommissionsBase = 0;
  let accountTaxesBase = 0;

  const tickerGroups = new Map<string, ParsedTransaction[]>();
  for (const tx of assetTx) {
    const isAccountLevelFee =
      (tx.ticker === 'КОМИССИЯ' || tx.ticker === 'НДФЛ' || tx.assetClass === 'Другое') &&
      (tx.type === 'commission' || tx.type === 'tax');
    if (isAccountLevelFee) {
      const fx = getFx(tx.currency);
      if (tx.type === 'commission') accountCommissionsBase += tx.amount * fx;
      else accountTaxesBase += tx.amount * fx;
      continue;
    }
    const key = tx.ticker || 'OTHER';
    const arr = tickerGroups.get(key) ?? [];
    arr.push(tx);
    tickerGroups.set(key, arr);
  }

  // Adaptive timeline granularity: daily when spanning <= 2 months & >= 3 days, else monthly
  const allDatesSet = new Set<string>();
  const allMonthsSet = new Set<string>();
  for (const tx of sortedTx) {
    if (tx.date.length >= 10) allDatesSet.add(tx.date.slice(0, 10));
    if (tx.date.length >= 7) allMonthsSet.add(tx.date.slice(0, 7));
  }
  const useDailyGranularity = allMonthsSet.size <= 2 && allDatesSet.size >= 3;
  const buckets = useDailyGranularity
    ? Array.from(allDatesSet).sort()
    : Array.from(allMonthsSet).sort();
  const getBucketKey = (isoDate: string) =>
    useDailyGranularity ? isoDate.slice(0, 10) : isoDate.slice(0, 7);

  const instruments: InstrumentMetrics[] = [];
  let totalVariationMargin = 0;

  for (const [ticker, txs] of tickerGroups.entries()) {
    const fifo: PositionFifoState = {
      longLots: [],
      shortLots: [],
      realizedPnl: 0,
      peakExposure: 0,
      lastTradePrice: 0,
    };
    let dividendsNative = 0;
    let variationMarginNative = 0;
    let hasVariationMargin = false;
    let commissionsNative = 0;
    let taxesNative = 0;
    let reportMarketPrice = 0;
    let lastKnownName = ticker;
    let assetClass = txs[0].assetClass;
    const currency = txs[0].currency;
    const fx = getFx(currency);
    let executionCount = 0;

    for (const tx of txs) {
      if (tx.name && tx.name !== ticker) lastKnownName = tx.name;
      if (tx.assetClass !== 'Другое') assetClass = tx.assetClass;
      if (tx.marketPrice && tx.marketPrice > 0) reportMarketPrice = tx.marketPrice;

      commissionsNative += tx.commission;
      taxesNative += tx.tax;

      if (tx.type === 'buy' || tx.type === 'sell') {
        executionCount++;
        const effectivePrice =
          tx.price > 0 ? tx.price : tx.quantity > 0 ? tx.amount / tx.quantity : 0;
        applyFifoTrade(fifo, tx.type, tx.quantity, effectivePrice, tx.date);
      } else if (tx.type === 'variation_margin') {
        hasVariationMargin = true;
        variationMarginNative += tx.amount;
      } else if (tx.type === 'dividend' || tx.type === 'coupon') {
        dividendsNative += tx.amount;
      } else if (tx.type === 'commission') {
        commissionsNative += tx.amount;
      } else if (tx.type === 'tax') {
        taxesNative += tx.amount;
      }
    }

    const isFutures = assetClass === 'Фьючерсы';
    const manualPrice = report.customPrices[ticker];
    let currentPrice = fifo.lastTradePrice;
    let priceSource: InstrumentMetrics['priceSource'] = 'last_trade';

    if (manualPrice !== undefined && manualPrice > 0) {
      const ratioMismatch =
        isFutures &&
        fifo.lastTradePrice > 0 &&
        Math.max(manualPrice / fifo.lastTradePrice, fifo.lastTradePrice / manualPrice) > 4;
      if (!ratioMismatch) {
        currentPrice = manualPrice;
        priceSource = 'manual';
      }
    } else if (reportMarketPrice > 0) {
      const ratioMismatch =
        isFutures &&
        fifo.lastTradePrice > 0 &&
        Math.max(reportMarketPrice / fifo.lastTradePrice, fifo.lastTradePrice / reportMarketPrice) > 4;
      if (!ratioMismatch) {
        currentPrice = reportMarketPrice;
        priceSource = 'report';
      }
    }

    const snap = computePositionSnapshot(fifo, currentPrice);
    const quantity = snap.netQty;
    const absQty = Math.abs(quantity);

    const marketValueNative = isFutures ? 0 : absQty * currentPrice;
    const marketValueBase = marketValueNative * fx;
    const costBasisBase = isFutures ? 0 : snap.costBasisNative * fx;

    const unrealizedPnlBase = hasVariationMargin ? 0 : snap.unrealizedPnlNative * fx;
    const realizedPnlBase = hasVariationMargin
      ? variationMarginNative * fx
      : fifo.realizedPnl * fx;
    if (hasVariationMargin) {
      totalVariationMargin += variationMarginNative * fx;
    }

    const dividendsBase = dividendsNative * fx;
    const commissionsBase = commissionsNative * fx;
    const taxesBase = taxesNative * fx;

    const peakDeployedBase = fifo.peakExposure * fx;
    const totalInvestedBase = peakDeployedBase;

    const totalReturnBase =
      unrealizedPnlBase + realizedPnlBase + dividendsBase - commissionsBase - taxesBase;

    let denominator = costBasisBase > 0 ? costBasisBase : peakDeployedBase;
    if (isFutures) {
      if (accountCapitalBase > 0) {
        denominator = accountCapitalBase;
      } else if (hasVariationMargin) {
        denominator = Math.max(Math.abs(totalReturnBase), commissionsBase * 5, 10000);
      }
    }
    const returnPct = denominator > 0 ? (totalReturnBase / denominator) * 100 : 0;
    const unrealizedPct =
      snap.costBasisNative > 0 && !hasVariationMargin
        ? (snap.unrealizedPnlNative / snap.costBasisNative) * 100
        : 0;

    // Build cumulative series for this instrument across shared timeline buckets
    const monthlySeries: InstrumentMetrics['monthlySeries'] = [];
    const simFifo: PositionFifoState = {
      longLots: [],
      shortLots: [],
      realizedPnl: 0,
      peakExposure: 0,
      lastTradePrice: 0,
    };
    let simDiv = 0;
    let simVm = 0;
    let simFees = 0;
    let txCursor = 0;

    for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
      const bucket = buckets[bIdx];
      while (txCursor < txs.length && getBucketKey(txs[txCursor].date) <= bucket) {
        const tx = txs[txCursor];
        simFees += tx.commission + tx.tax;
        if (tx.type === 'buy' || tx.type === 'sell') {
          const p = tx.price > 0 ? tx.price : tx.quantity > 0 ? tx.amount / tx.quantity : 0;
          applyFifoTrade(simFifo, tx.type, tx.quantity, p, tx.date);
        } else if (tx.type === 'variation_margin') {
          simVm += tx.amount;
        } else if (tx.type === 'dividend' || tx.type === 'coupon') {
          simDiv += tx.amount;
        } else if (tx.type === 'commission' || tx.type === 'tax') {
          simFees += tx.amount;
        }
        txCursor++;
      }

      const markPrice =
        bIdx === buckets.length - 1 ? currentPrice : simFifo.lastTradePrice;
      const simSnap = computePositionSnapshot(simFifo, markPrice);
      const simRealized = hasVariationMargin ? simVm : simFifo.realizedPnl;
      const simUnrealized = hasVariationMargin ? 0 : simSnap.unrealizedPnlNative;
      const cumRetBase = (simRealized + simDiv - simFees + simUnrealized) * fx;

      let seriesDenom = simFifo.peakExposure * fx;
      if (isFutures) {
        seriesDenom = denominator;
      }
      monthlySeries.push({
        month: bucket,
        cumulativeReturnBase: cumRetBase,
        cumulativeReturnPct: seriesDenom > 0 ? (cumRetBase / seriesDenom) * 100 : 0,
      });
    }

    instruments.push({
      ticker,
      name: lastKnownName,
      assetClass,
      currency,
      quantity,
      avgBuyPrice: snap.avgBuyPrice,
      currentPrice,
      priceSource,
      costBasisNative: isFutures ? 0 : snap.costBasisNative,
      marketValueNative,
      marketValueBase,
      costBasisBase,
      unrealizedPnlBase,
      realizedPnlBase,
      dividendsBase,
      commissionsBase,
      taxesBase,
      totalReturnBase,
      totalInvestedBase,
      returnPct,
      unrealizedPct,
      weightPct: 0,
      tradeCount: executionCount || txs.length,
      firstTradeDate: txs[0].date,
      lastTradeDate: txs[txs.length - 1].date,
      sourceTickers: [ticker],
      priceTargetTicker: ticker,
      monthlySeries,
    });
  }

  // Optional grouping of futures contracts by base ticker without expiration date (e.g. NG-9.26 + NG-10.26 -> NG)
  let finalInstruments: InstrumentMetrics[] = instruments;
  if (options?.groupFuturesByBase) {
    const nonFuturesTickers = new Set(
      instruments.filter((i) => i.assetClass !== 'Фьючерсы').map((i) => i.ticker.toUpperCase())
    );
    const nonFuturesList: InstrumentMetrics[] = [];
    const futuresByGroup = new Map<string, InstrumentMetrics[]>();

    for (const inst of instruments) {
      if (inst.assetClass !== 'Фьючерсы') {
        nonFuturesList.push(inst);
        continue;
      }
      const base = extractBaseFuturesTicker(inst.ticker);
      const groupTicker = nonFuturesTickers.has(base) ? `${base} (фьюч.)` : base;
      const arr = futuresByGroup.get(groupTicker) ?? [];
      arr.push(inst);
      futuresByGroup.set(groupTicker, arr);
    }

    const groupedFutures: InstrumentMetrics[] = [];
    for (const [groupTicker, group] of futuresByGroup.entries()) {
      if (group.length === 1) {
        const single = group[0];
        groupedFutures.push({
          ...single,
          ticker: groupTicker,
          name: stripFuturesExpiryFromName(single.name) || groupTicker,
          sourceTickers: single.sourceTickers ?? [single.ticker],
          priceTargetTicker: single.ticker,
        });
        continue;
      }

      const quantity = group.reduce((s, i) => s + i.quantity, 0);
      const openSub = group.filter((i) => Math.abs(i.quantity) > 1e-6);
      const openAbsSum = openSub.reduce((s, i) => s + Math.abs(i.quantity), 0);

      const avgBuyPrice =
        openAbsSum > 1e-6
          ? openSub.reduce((s, i) => s + Math.abs(i.quantity) * i.avgBuyPrice, 0) / openAbsSum
          : 0;
      const currentPrice =
        openAbsSum > 1e-6
          ? openSub.reduce((s, i) => s + Math.abs(i.quantity) * i.currentPrice, 0) / openAbsSum
          : group[group.length - 1].currentPrice;

      const unrealizedPnlBase = group.reduce((s, i) => s + i.unrealizedPnlBase, 0);
      const realizedPnlBase = group.reduce((s, i) => s + i.realizedPnlBase, 0);
      const dividendsBase = group.reduce((s, i) => s + i.dividendsBase, 0);
      const commissionsBase = group.reduce((s, i) => s + i.commissionsBase, 0);
      const taxesBase = group.reduce((s, i) => s + i.taxesBase, 0);
      const totalReturnBase =
        unrealizedPnlBase + realizedPnlBase + dividendsBase - commissionsBase - taxesBase;
      const totalInvestedBase = group.reduce((s, i) => s + i.totalInvestedBase, 0);

      const hasGroupVm = group.some((i) => {
        const rawTxs = tickerGroups.get(i.ticker) ?? [];
        return rawTxs.some((t) => t.type === 'variation_margin');
      });

      let groupDenom = totalInvestedBase;
      if (accountCapitalBase > 0) {
        groupDenom = accountCapitalBase;
      } else if (hasGroupVm) {
        groupDenom = Math.max(Math.abs(totalReturnBase), commissionsBase * 5, 10000);
      }
      const returnPct = groupDenom > 0 ? (totalReturnBase / groupDenom) * 100 : 0;

      const mergedSeries = buckets.map((bucket, bIdx) => {
        const cumRetBase = group.reduce(
          (s, i) => s + (i.monthlySeries[bIdx]?.cumulativeReturnBase ?? 0),
          0
        );
        return {
          month: bucket,
          cumulativeReturnBase: cumRetBase,
          cumulativeReturnPct: groupDenom > 0 ? (cumRetBase / groupDenom) * 100 : 0,
        };
      });

      const firstTradeDate = group.reduce(
        (minD, i) => (i.firstTradeDate < minD ? i.firstTradeDate : minD),
        group[0].firstTradeDate
      );
      const lastTradeDate = group.reduce(
        (maxD, i) => (i.lastTradeDate > maxD ? i.lastTradeDate : maxD),
        group[0].lastTradeDate
      );

      const sortedSourceTickers = group.map((i) => i.ticker).sort();
      const baseName = stripFuturesExpiryFromName(group[group.length - 1].name);

      groupedFutures.push({
        ticker: groupTicker,
        name: baseName || groupTicker,
        assetClass: 'Фьючерсы',
        currency: group[0].currency,
        quantity,
        avgBuyPrice,
        currentPrice,
        priceSource: openSub.length === 1 ? openSub[0].priceSource : 'last_trade',
        costBasisNative: 0,
        marketValueNative: 0,
        marketValueBase: 0,
        costBasisBase: 0,
        unrealizedPnlBase,
        realizedPnlBase,
        dividendsBase,
        commissionsBase,
        taxesBase,
        totalReturnBase,
        totalInvestedBase,
        returnPct,
        unrealizedPct: 0,
        weightPct: 0,
        tradeCount: group.reduce((s, i) => s + i.tradeCount, 0),
        firstTradeDate,
        lastTradeDate,
        sourceTickers: sortedSourceTickers,
        priceTargetTicker: openSub.length === 1 ? openSub[0].ticker : null,
        monthlySeries: mergedSeries,
      });
    }

    finalInstruments = [...nonFuturesList, ...groupedFutures];
  }

  const totalMarketValue = finalInstruments.reduce((s, i) => s + i.marketValueBase, 0);
  for (const inst of finalInstruments) {
    inst.weightPct = totalMarketValue > 0 ? (inst.marketValueBase / totalMarketValue) * 100 : 0;
  }

  finalInstruments.sort((a, b) =>
    b.marketValueBase !== a.marketValueBase
      ? b.marketValueBase - a.marketValueBase
      : Math.abs(b.totalReturnBase) - Math.abs(a.totalReturnBase)
  );

  const totalCostBasis = instruments.reduce((s, i) => s + i.costBasisBase, 0);
  const totalUnrealizedPnl = instruments.reduce((s, i) => s + i.unrealizedPnlBase, 0);
  const totalRealizedPnl = instruments.reduce((s, i) => s + i.realizedPnlBase, 0);
  const totalDividends = instruments.reduce((s, i) => s + i.dividendsBase, 0);
  const totalCommissions =
    instruments.reduce((s, i) => s + i.commissionsBase, 0) + accountCommissionsBase;
  const totalTaxes = instruments.reduce((s, i) => s + i.taxesBase, 0) + accountTaxesBase;
  const totalNetReturn =
    totalUnrealizedPnl + totalRealizedPnl + totalDividends - totalCommissions - totalTaxes;

  // Build portfolio-wide timeline (monthly or daily for single-month reports)
  const timeline: PortfolioTimelinePoint[] = [];
  const runningByTicker = new Map<string, PositionFifoState>();
  const tickerMetaMap = new Map<
    string,
    { currency: string; isFutures: boolean; currentPrice: number; hasVariationMargin: boolean }
  >();
  for (const inst of instruments) {
    const rawTxs = tickerGroups.get(inst.ticker) ?? [];
    tickerMetaMap.set(inst.ticker, {
      currency: inst.currency,
      isFutures: inst.assetClass === 'Фьючерсы',
      currentPrice: inst.currentPrice,
      hasVariationMargin: rawTxs.some((t) => t.type === 'variation_margin'),
    });
  }

  let runDividends = 0;
  let runVariationMargin = 0;
  let runFees = 0;
  let runDeposits = 0;
  let runOpeningSec = 0;
  let runCashBalance = 0;
  const cashByCurrMap = new Map<string, number>();
  const addCurrCash = (curr: string, delta: number) => {
    const key = curr || baseCurrency;
    cashByCurrMap.set(key, (cashByCurrMap.get(key) ?? 0) + delta);
  };
  let peakCapitalBase = 0;
  let cursor = 0;

  for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
    const bucket = buckets[bIdx];
    while (cursor < sortedTx.length && getBucketKey(sortedTx[cursor].date) <= bucket) {
      const tx = sortedTx[cursor];
      const fx = getFx(tx.currency);

      if (tx.type === 'deposit') {
        runDeposits += tx.amount * fx;
        runCashBalance += tx.amount * fx;
        addCurrCash(tx.currency, tx.amount);
        cursor++;
        continue;
      }
      if (tx.type === 'withdrawal') {
        runDeposits -= tx.amount * fx;
        runCashBalance -= tx.amount * fx;
        addCurrCash(tx.currency, -tx.amount);
        cursor++;
        continue;
      }

      const feeNative = tx.commission + tx.tax;
      const feeFx = feeNative * fx;
      runFees += feeFx;
      runCashBalance -= feeFx;
      if (feeNative !== 0) addCurrCash(tx.currency, -feeNative);

      const isAccountLevelFee =
        (tx.ticker === 'КОМИССИЯ' || tx.ticker === 'НДФЛ' || tx.assetClass === 'Другое') &&
        (tx.type === 'commission' || tx.type === 'tax');

      if (!isAccountLevelFee) {
        if (tx.type === 'buy' || tx.type === 'sell') {
          let state = runningByTicker.get(tx.ticker);
          if (!state) {
            state = { longLots: [], shortLots: [], realizedPnl: 0, peakExposure: 0, lastTradePrice: 0 };
            runningByTicker.set(tx.ticker, state);
          }
          const p = tx.price > 0 ? tx.price : tx.quantity > 0 ? tx.amount / tx.quantity : 0;
          applyFifoTrade(state, tx.type, tx.quantity, p, tx.date);

          const tradeAmtNative = tx.amount || tx.quantity * p;
          const tradeAmtBase = tradeAmtNative * fx;
          if (tx.assetClass !== 'Фьючерсы') {
            if (isOpeningTx(tx)) {
              if (tx.type === 'buy') runOpeningSec += tradeAmtBase;
            } else {
              if (tx.type === 'buy') {
                runCashBalance -= tradeAmtBase;
                addCurrCash(tx.currency, -tradeAmtNative);
              } else {
                runCashBalance += tradeAmtBase;
                addCurrCash(tx.currency, tradeAmtNative);
              }
            }
          }
        } else if (tx.type === 'variation_margin') {
          const vmBase = tx.amount * fx;
          runVariationMargin += vmBase;
          runCashBalance += vmBase;
          addCurrCash(tx.currency, tx.amount);
        } else if (tx.type === 'dividend' || tx.type === 'coupon') {
          const divBase = tx.amount * fx;
          runDividends += divBase;
          runCashBalance += divBase;
          addCurrCash(tx.currency, tx.amount);
        } else if (tx.type === 'commission' || tx.type === 'tax') {
          const amtBase = tx.amount * fx;
          runFees += amtBase;
          runCashBalance -= amtBase;
          addCurrCash(tx.currency, -tx.amount);
        }
      } else if (tx.type === 'commission' || tx.type === 'tax') {
        const amtBase = tx.amount * fx;
        runFees += amtBase;
        runCashBalance -= amtBase;
        addCurrCash(tx.currency, -tx.amount);
      }
      cursor++;
    }

    let currentHoldingsCost = 0;
    let currentHoldingsMarket = 0;
    let runRealizedNonVm = 0;
    let runUnrealizedAll = 0;

    for (const [tkr, state] of runningByTicker.entries()) {
      const meta = tickerMetaMap.get(tkr);
      const fx = getFx(meta?.currency ?? baseCurrency);
      const markPrice =
        bIdx === buckets.length - 1
          ? meta?.currentPrice ?? state.lastTradePrice
          : state.lastTradePrice;
      const snap = computePositionSnapshot(state, markPrice);

      if (!meta?.hasVariationMargin) {
        runRealizedNonVm += state.realizedPnl * fx;
        runUnrealizedAll += snap.unrealizedPnlNative * fx;
      }

      if (!meta?.isFutures) {
        currentHoldingsCost += snap.costBasisNative * fx;
        currentHoldingsMarket += Math.abs(snap.netQty) * markPrice * fx;
      }
    }

    const totalPnl =
      runUnrealizedAll + runRealizedNonVm + runVariationMargin + runDividends - runFees;

    const investedAtBucket = hasCashTracking
      ? Math.max(0, runDeposits + runOpeningSec)
      : currentHoldingsCost;
    const valueAtBucket = hasCashTracking
      ? currentHoldingsMarket + runCashBalance
      : currentHoldingsMarket;

    peakCapitalBase = Math.max(peakCapitalBase, investedAtBucket, currentHoldingsCost);
    const denom = peakCapitalBase > 0 ? peakCapitalBase : totalCostBasis;
    const retPct = denom > 0 ? (totalPnl / denom) * 100 : 0;

    timeline.push({
      date: bucket,
      label: formatMonthRu(bucket),
      investedCapital: investedAtBucket,
      portfolioValue: valueAtBucket,
      totalPnl,
      returnPct: retPct,
      dividendsCumulative: runDividends,
    });
  }

  let reconBase = 0;
  for (const [curr, diff] of reconEntries) {
    addCurrCash(curr, diff);
    reconBase += diff * getFx(curr);
  }
  if (hasCashTracking && reconBase !== 0 && timeline.length > 0) {
    timeline[timeline.length - 1].portfolioValue += reconBase;
  }

  const cashByCurrency = hasCashTracking
    ? Array.from(cashByCurrMap.entries())
        .map(([currency, balance]) => ({
          currency,
          balance,
          balanceBase: balance * getFx(currency),
        }))
        .filter((c) => Math.abs(c.balance) > 0.005 || c.currency === baseCurrency)
        .sort((a, b) => Math.abs(b.balanceBase) - Math.abs(a.balanceBase))
    : [];

  const finalCashBalance = hasCashTracking ? runCashBalance + reconBase : 0;
  const totalAccountValue = hasCashTracking ? totalMarketValue + finalCashBalance : totalMarketValue;

  const portfolioReturnDenom = hasCashTracking
    ? Math.max(accountCapitalBase, peakCapitalBase, totalCostBasis)
    : totalCostBasis > 0
    ? Math.max(totalCostBasis, peakCapitalBase)
    : finalInstruments.reduce((s, i) => s + (i.assetClass === 'Фьючерсы' ? 0 : i.totalInvestedBase), 0) ||
      peakCapitalBase;

  const totalReturnPct =
    portfolioReturnDenom > 0 ? (totalNetReturn / portfolioReturnDenom) * 100 : 0;

  const classMap = new Map<string, number>();
  const currMap = new Map<string, number>();
  for (const inst of finalInstruments) {
    if (inst.marketValueBase <= 0) continue;
    classMap.set(inst.assetClass, (classMap.get(inst.assetClass) ?? 0) + inst.marketValueBase);
    currMap.set(inst.currency, (currMap.get(inst.currency) ?? 0) + inst.marketValueBase);
  }
  if (hasCashTracking && finalCashBalance > 0) {
    classMap.set('Денежные средства', (classMap.get('Денежные средства') ?? 0) + finalCashBalance);
    for (const c of cashByCurrency) {
      if (c.balanceBase > 0) {
        currMap.set(c.currency, (currMap.get(c.currency) ?? 0) + c.balanceBase);
      }
    }
  }
  const allocationTotal = Array.from(classMap.values()).reduce((s, v) => s + v, 0);

  const allocationByClass = Array.from(classMap.entries())
    .map(([label, value]) => ({
      label,
      value,
      pct: allocationTotal > 0 ? (value / allocationTotal) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);

  const allocationByCurrency = Array.from(currMap.entries())
    .map(([label, value]) => ({
      label,
      value,
      pct: allocationTotal > 0 ? (value / allocationTotal) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);

  return {
    baseCurrency,
    totalMarketValue,
    totalAccountValue,
    cashBalance: finalCashBalance,
    cashByCurrency,
    hasCashTracking,
    totalCostBasis,
    totalUnrealizedPnl,
    totalRealizedPnl,
    totalVariationMargin,
    totalDividends,
    totalCommissions,
    totalTaxes,
    totalNetReturn,
    totalReturnPct,
    netCashFlowInvested: portfolioReturnDenom,
    openPositionsCount: finalInstruments.filter((i) => Math.abs(i.quantity) > 1e-6).length,
    closedPositionsCount: finalInstruments.filter((i) => Math.abs(i.quantity) <= 1e-6).length,
    instruments: finalInstruments,
    timeline,
    allocationByClass,
    allocationByCurrency,
  };
}
