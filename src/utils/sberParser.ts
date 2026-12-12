import type {
  AssetClass,
  CurrencyCode,
  ParsedTransaction,
} from '../types/portfolio';
import {
  normalizeAssetClass,
  normalizeCurrency,
  parseDateToISO,
  parseNumber,
} from './reportParser';

export interface SberExtractedResult {
  transactions: ParsedTransaction[];
  marketPrices: Record<string, number>;
  cashReconciliation?: Record<string, number>;
  summary: {
    tradesCount: number;
    cashFlowsCount: number;
    positionsCount: number;
    openingPositionsCount: number;
    reportEndDate?: string;
  };
}

// Common Russian MOEX security names & ISIN prefixes to clean readable tickers
const KNOWN_NAME_TO_TICKER: [RegExp, string, AssetClass?][] = [
  [/сбербанк.*прив|sberp/i, 'SBERP', 'Акции'],
  [/сбербанк|sber/i, 'SBER', 'Акции'],
  [/лукойл|lukoil|lkoh/i, 'LKOH', 'Акции'],
  [/газпром\s*нефт|sibn/i, 'SIBN', 'Акции'],
  [/газпром|gazp/i, 'GAZP', 'Акции'],
  [/роснефт|rosn/i, 'ROSN', 'Акции'],
  [/новатэк|nvtk/i, 'NVTK', 'Акции'],
  [/татнефт.*прив|tatnp/i, 'TATNP', 'Акции'],
  [/татнефт|tatn/i, 'TATN', 'Акции'],
  [/сургут.*прив|sngsp/i, 'SNGSP', 'Акции'],
  [/сургут|sngs/i, 'SNGS', 'Акции'],
  [/яндекс|yandex|ydex/i, 'YDEX', 'Акции'],
  [/норникел|гмк|gmkn/i, 'GMKN', 'Акции'],
  [/полюс|plzl/i, 'PLZL', 'Акции'],
  [/северстал|chmf/i, 'CHMF', 'Акции'],
  [/нлмк|nlmk/i, 'NLMK', 'Акции'],
  [/ммк|magn/i, 'MAGN', 'Акции'],
  [/магнит|mgnt/i, 'MGNT', 'Акции'],
  [/пятероч|x5|х5|five/i, 'X5', 'Акции'],
  [/озон|ozon/i, 'OZON', 'Акции'],
  [/т-технолог|тинькофф|tcsg|\bt\b.*мкпао/i, 'T', 'Акции'],
  [/московск.*бирж|мосбирж|moex/i, 'MOEX', 'Акции'],
  [/втб|vtbr/i, 'VTBR', 'Акции'],
  [/мтс|mtss/i, 'MTSS', 'Акции'],
  [/ростелеком|rtkm/i, 'RTKM', 'Акции'],
  [/алроса|alrs/i, 'ALRS', 'Акции'],
  [/фосагро|phor/i, 'PHOR', 'Акции'],
  [/интер\s*рао|irao/i, 'IRAO', 'Акции'],
  [/русгидро|hydr/i, 'HYDR', 'Акции'],
  [/аэрофлот|aflt/i, 'AFLT', 'Акции'],
  [/пик|pikk/i, 'PIKK', 'Акции'],
  [/совкомфлот|flot/i, 'FLOT', 'Акции'],
  [/совкомбанк|svcb/i, 'SVCB', 'Акции'],
  [/астра|astr/i, 'ASTR', 'Акции'],
  [/позитив|posi/i, 'POSI', 'Акции'],
  [/хэдхантер|head|hhru/i, 'HEAD', 'Акции'],
  [/транснефт|trnf/i, 'TRNFP', 'Акции'],
  [/башнефт.*прив|banep/i, 'BANEP', 'Акции'],
  [/башнефт|bane/i, 'BANE', 'Акции'],
  [/ликвидность|lqdt/i, 'LQDT', 'ETF / Фонды'],
  [/sbmm|первая.*сберегательн/i, 'SBMM', 'ETF / Фонды'],
  [/sbmx|топ российских акций/i, 'SBMX', 'ETF / Фонды'],
  [/sbgb|государственные облигации/i, 'SBGB', 'ETF / Фонды'],
  [/sbcb|корпоративные облигации/i, 'SBCB', 'ETF / Фонды'],
  [/sbrb/i, 'SBRB', 'ETF / Фонды'],
  [/tmos/i, 'TMOS', 'ETF / Фонды'],
  [/gold|золото.*бпиф|sbgd/i, 'SBGD', 'ETF / Фонды'],
  [/аква|иннарктика|aqua/i, 'AQUA', 'Акции'],
  [/белуга|новабев|belu/i, 'BELU', 'Акции'],
  [/самолет|smlt/i, 'SMLT', 'Акции'],
  [/лср|lsrg/i, 'LSRG', 'Акции'],
  [/юнипро|upro/i, 'UPRO', 'Акции'],
  [/эн\+|enpg/i, 'ENPG', 'Акции'],
  [/русал|rual/i, 'RUAL', 'Акции'],
  [/мечел|mtlr/i, 'MTLR', 'Акции'],
  [/распадск|rasp/i, 'RASP', 'Акции'],
];

function genId(prefix = 'sb'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

// Extract MOEX FORTS futures tickers: Si-12.26, RTS-3.26, SiH6, RIH6, BRF6, USDRUBF, GLDRUBF, etc.
const PERPETUAL_FUTURES_RE = /\b(USDRUBF|EURRUBF|CNYRUBF|IMOEXF|GLDRUBF|SBERF|GAZPF|RGBIF|[A-Z]{3,6}RUBF)\b/i;
const DASH_DOT_FUTURES_RE = /\b([A-Za-z]{2,8}[-_]\d{1,2}\.\d{2,4})\b/;
const SHORT_FUTURES_RE = /\b([A-Z]{2,4}[FGHJKMNQUVXZ]\d{1,2})\b/;
const MIXED_SI_EU_FUTURES_RE = /\b((?:Si|Eu|Ed|Br|Ng|Gd|Sv|Sr|Gz|Lk|Mx|Ri|Cr|Cn)[FGHJKMNQUVXZ]\d{1,2})\b/i;

export function extractFuturesTicker(text: string): string | null {
  if (!text) return null;
  const dashDot = text.match(DASH_DOT_FUTURES_RE);
  if (dashDot) return dashDot[1];

  const perp = text.match(PERPETUAL_FUTURES_RE);
  if (perp) return perp[1].toUpperCase();

  const mixed = text.match(MIXED_SI_EU_FUTURES_RE);
  if (mixed) return mixed[1].toUpperCase();

  const shortMatch = text.match(SHORT_FUTURES_RE);
  if (shortMatch) {
    const candidate = shortMatch[1];
    // Avoid false positives like RU000... ISIN prefixes or common non-futures words
    if (!candidate.startsWith('RU') && !candidate.startsWith('SU') && !candidate.startsWith('US')) {
      return candidate;
    }
  }
  return null;
}

export function extractBaseFuturesTicker(ticker: string): string {
  const trimmed = ticker.trim();
  if (!trimmed) return trimmed;

  // Dash/underscore/dot + month.year expiry: NG-9.26, GAZR-12.26, Si-12.2026
  const dashDot = trimmed.match(/^([A-Za-z0-9]{1,12})[-_.]?\d{1,2}\.\d{2,4}$/);
  if (dashDot) {
    return dashDot[1].toUpperCase();
  }

  // Short FORTS contract ticker: NGV6, NGZ6, SiH6, BRK6, SRM6
  const shortForts = trimmed.match(/^([A-Za-z]{2,5})[FGHJKMNQUVXZ]\d{1,2}$/);
  if (shortForts) {
    const upper = trimmed.toUpperCase();
    if (!upper.startsWith('RU') && !upper.startsWith('SU') && !upper.startsWith('US')) {
      return shortForts[1].toUpperCase();
    }
  }

  return trimmed.toUpperCase();
}

export function resolveSberSecurity(
  rawCode: string,
  rawName: string,
  isinToTickerMap: Map<string, { ticker: string; name: string; assetClass: AssetClass }>
): { ticker: string; name: string; assetClass: AssetClass } {
  const code = rawCode.trim();
  const name = rawName.trim();
  const combined = `${code} ${name}`.trim();

  // Check already learned ISIN/code map first
  if (code && isinToTickerMap.has(code.toUpperCase())) {
    return isinToTickerMap.get(code.toUpperCase())!;
  }

  // Check futures contracts BEFORE stock name matching (e.g. "Фьючерс Сбербанк SRH6" must be SRH6, not SBER)
  const futuresCode = extractFuturesTicker(code) || extractFuturesTicker(name);
  const looksLikeFutures =
    Boolean(futuresCode) || /фьючерс|срочн|контракт|forts/i.test(combined);
  if (futuresCode) {
    const info: { ticker: string; name: string; assetClass: AssetClass } = {
      ticker: futuresCode.toUpperCase(),
      name: name || futuresCode.toUpperCase(),
      assetClass: 'Фьючерсы',
    };
    if (code) isinToTickerMap.set(code.toUpperCase(), info);
    return info;
  }
  if (looksLikeFutures && code) {
    const cleanF = code.replace(/[()]/g, '').trim().toUpperCase().slice(0, 16);
    const info: { ticker: string; name: string; assetClass: AssetClass } = {
      ticker: cleanF,
      name: name || cleanF,
      assetClass: 'Фьючерсы',
    };
    isinToTickerMap.set(code.toUpperCase(), info);
    return info;
  }

  // Handle ОФЗ / Bonds (e.g. "ОФЗ 26238" or "ОФЗ-ПД 26238" or ISIN SU26238RMFS5)
  const ofzMatch = combined.match(/ОФЗ[^\d]*(\d{5})/i) || code.match(/SU(\d{5})/i);
  if (ofzMatch) {
    const ticker = `SU${ofzMatch[1]}`;
    const info: { ticker: string; name: string; assetClass: AssetClass } = {
      ticker,
      name: name || `ОФЗ ${ofzMatch[1]}`,
      assetClass: 'Облигации',
    };
    if (code) isinToTickerMap.set(code.toUpperCase(), info);
    return info;
  }

  // If code looks like a clean short exchange ticker (e.g. SBER, LKOH, SU26238RMFS5 -> wait, ISIN is 12 chars)
  const isIsin = /^[A-Z]{2}[A-Z0-9]{10}$/i.test(code);
  if (code && !isIsin && /^[A-Z0-9_-]{2,12}$/i.test(code)) {
    const t = code.toUpperCase();
    const assetClass = normalizeAssetClass('', t, name);
    const info = { ticker: t, name: name || t, assetClass };
    isinToTickerMap.set(t, info);
    return info;
  }

  // Match well-known Russian issuers/funds from name
  for (const [regex, ticker, forcedClass] of KNOWN_NAME_TO_TICKER) {
    if (regex.test(combined)) {
      const info = {
        ticker,
        name: name || ticker,
        assetClass: forcedClass ?? normalizeAssetClass('', ticker, name),
      };
      if (code) isinToTickerMap.set(code.toUpperCase(), info);
      return info;
    }
  }

  // Fallback for corporate bonds or unfamiliar ISINs: derive readable short code
  const assetClass = normalizeAssetClass('', code, name);
  let fallbackTicker = code.toUpperCase();
  if (isIsin && name) {
    // e.g. "Самолет ГК-БО-П13" -> take concise prefix or ISIN last 6
    const cleanWords = name
      .replace(/ПАО|АО|ООО|МКПАО|ОАО|ЗАО|БПИФ|УК|«|»|"/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (cleanWords.length > 0 && cleanWords[0].length <= 10) {
      fallbackTicker = cleanWords.slice(0, 2).join(' ').slice(0, 14).toUpperCase();
    } else {
      fallbackTicker = code.toUpperCase();
    }
  } else if (!fallbackTicker && name) {
    fallbackTicker = name.slice(0, 14).toUpperCase();
  }

  const info = {
    ticker: fallbackTicker || 'ASSET',
    name: name || fallbackTicker || 'Инструмент',
    assetClass,
  };
  if (code) isinToTickerMap.set(code.toUpperCase(), info);
  return info;
}

function isColumnNumberingRow(row: string[]): boolean {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 3) return false;
  let seqMatches = 0;
  for (let i = 0; i < nonEmpty.length; i++) {
    if (/^\d{1,2}$/.test(nonEmpty[i])) seqMatches++;
  }
  return seqMatches >= nonEmpty.length * 0.7;
}

function isSummaryOrSectionRow(row: string[]): boolean {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  if (nonEmpty.length === 1) return true; // Banner row like "Площадка: Фондовый рынок МБ"
  const joined = nonEmpty.join(' ').toLowerCase();
  const firstCell = (row[0] ?? '').trim().toLowerCase();
  if (
    joined.startsWith('итого') ||
    joined.includes('итого по') ||
    joined.includes('итого:') ||
    joined.includes('итого,') ||
    firstCell.includes('итого') ||
    joined.startsWith('всего') ||
    joined.includes('всего по') ||
    joined.includes(', всего') ||
    firstCell.includes('всего') ||
    joined.startsWith('в т.ч.') ||
    joined.startsWith('в том числе') ||
    joined.startsWith('площадка:') ||
    joined.startsWith('рынок:') ||
    joined.startsWith('торговая площадка:') ||
    joined.startsWith('стоимость портфеля') ||
    joined.startsWith('оценка портфеля') ||
    joined.startsWith('total')
  ) {
    return true;
  }
  return false;
}

export function flattenTableHeaders(matrix: string[][], headerStartIdx: number): {
  headers: string[];
  dataStartIdx: number;
} {
  if (matrix.length === 0) return { headers: [], dataStartIdx: 0 };

  const row0 = matrix[headerStartIdx] || [];
  const row1 = matrix[headerStartIdx + 1] || [];

  // Detect if row1 is actually a second header row (e.g. "Начало периода" -> "Кол-во | Рыночная цена")
  // Signs: row0 has empty cells from colspan, or row1 contains header words and no date/numbers
  const row1HasDate = row1.some((c) => /\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2}/.test(c));
  const row1HeaderWords = row1.filter((c) =>
    /кол-во|количество|цена|стоимость|нкд|номинал|шт|валюта|сумма|вид|дата|время|комисс|план|факт|изменен/i.test(
      c
    )
  ).length;
  const row0HasGaps = row0.some((c) => c === '');

  let headers: string[] = [];
  let dataStartIdx = headerStartIdx + 1;

  if (row1.length > 0 && !row1HasDate && (row1HeaderWords >= 2 || (row0HasGaps && row1HeaderWords >= 1))) {
    // Propagate row0 parent headers horizontally across empty colspan gaps
    const expandedRow0: string[] = [];
    let lastParent = '';
    const maxLen = Math.max(row0.length, row1.length);
    for (let c = 0; c < maxLen; c++) {
      const cell0 = (row0[c] ?? '').trim();
      if (cell0) lastParent = cell0;
      // Only carry parent over if row1 actually has a subheader under it
      expandedRow0[c] = cell0 || (row1[c] ? lastParent : '');
    }
    headers = Array.from({ length: maxLen }, (_, c) => {
      const p = expandedRow0[c]?.trim() ?? '';
      const ch = (row1[c] ?? '').trim();
      if (p && ch && p !== ch) return `${p} / ${ch}`;
      return ch || p || `Колонка ${c + 1}`;
    });
    dataStartIdx = headerStartIdx + 2;
  } else {
    headers = row0.map((h, i) => h.trim() || `Колонка ${i + 1}`);
  }

  // Skip optional numbering row ("1 | 2 | 3 | 4 ...")
  if (dataStartIdx < matrix.length && isColumnNumberingRow(matrix[dataStartIdx])) {
    dataStartIdx++;
  }

  return { headers, dataStartIdx };
}

function findHeaderCol(headers: string[], patterns: RegExp[], exclude: RegExp[] = []): number {
  for (const pat of patterns) {
    const idx = headers.findIndex((h) => {
      const s = h.trim();
      if (!s) return false;
      if (exclude.some((ex) => ex.test(s))) return false;
      return pat.test(s);
    });
    if (idx !== -1) return idx;
  }
  return -1;
}

export function isLikelySberbankReport(
  tables: { name: string; matrix: string[][] }[],
  fullTextSample: string
): boolean {
  const lower = fullTextSample.toLowerCase();
  if (lower.includes('сбербанк') || lower.includes('sberbank') || lower.includes('сберинвестиц')) {
    return true;
  }
  const tableNames = tables.map((t) => t.name.toLowerCase()).join(' ');
  const hasPortfolioTable = tableNames.includes('портфель ценных бумаг');
  const hasTradesTable =
    tableNames.includes('сделки купли/продажи') ||
    tableNames.includes('сделки на срочном рынке') ||
    tableNames.includes('сделки с фьючерс');
  return hasPortfolioTable || hasTradesTable;
}

export function parseSberbankReport(
  tables: { name: string; matrix: string[][] }[],
  fullText: string
): SberExtractedResult | null {
  const isinMap = new Map<string, { ticker: string; name: string; assetClass: AssetClass }>();
  const transactions: ParsedTransaction[] = [];
  const marketPrices: Record<string, number> = {};

  let tradesCount = 0;
  let cashFlowsCount = 0;
  let positionsCount = 0;
  let openingPositionsCount = 0;

  // Try extracting report period dates from fullText (e.g. "за период с 01.01.2026 по 30.11.2026")
  let reportStartDate = '';
  let reportEndDate = '';
  const periodMatch = fullText.match(
    /за\s+период\s+с\s+(\d{2}\.\d{2}\.\d{4})\s+по\s+(\d{2}\.\d{2}\.\d{4})/i
  );
  if (periodMatch) {
    reportStartDate = parseDateToISO(periodMatch[1]);
    reportEndDate = parseDateToISO(periodMatch[2]);
  }

  // Classify tables by title & headers
  const directoryTables: { name: string; matrix: string[][] }[] = [];
  const assetSummaryTables: { name: string; matrix: string[][] }[] = [];
  const cashSummaryTables: { name: string; matrix: string[][] }[] = [];
  const portfolioTables: { name: string; matrix: string[][] }[] = [];
  const tradesTables: { name: string; matrix: string[][] }[] = [];
  const cashTables: { name: string; matrix: string[][] }[] = [];
  const dividendTables: { name: string; matrix: string[][] }[] = [];

  for (const tbl of tables) {
    const tName = tbl.name.toLowerCase();
    const headStr = tbl.matrix
      .slice(0, 4)
      .flat()
      .join(' ')
      .toLowerCase();

    // Skip REPO tables completely (overnight/collateral REPO inflates turnover by millions)
    if (tName.includes('репо') || tName.includes('repo')) continue;

    if (
      tName.includes('справочник ценных') ||
      (headStr.includes('эмитент') && headStr.includes('isin') && headStr.includes('код'))
    ) {
      directoryTables.push(tbl);
    } else if (
      tName.includes('оценка активов') ||
      (headStr.includes('торговая площадка') &&
        headStr.includes('ценные бумаги') &&
        headStr.includes('денежные средства') &&
        headStr.includes('всего'))
    ) {
      assetSummaryTables.push(tbl);
    } else if (
      tName.includes('сводная информация по движению') ||
      (tName.includes('денежные средства') && !tName.includes('движение денежных')) ||
      (headStr.includes('входящий остаток') && headStr.includes('вариационная маржа')) ||
      (headStr.includes('торговая площадка') && headStr.includes('начало периода') && headStr.includes('плановый исходящий'))
    ) {
      cashSummaryTables.push(tbl);
    } else if (
      tName.includes('сделки купли') ||
      tName.includes('сделки с цб') ||
      tName.includes('сделки на срочном') ||
      tName.includes('сделки с фьючерс') ||
      tName.includes('срочные сделки') ||
      (headStr.includes('дата') &&
        (headStr.includes('вид') || headStr.includes('операц') || headStr.includes('покуп')) &&
        headStr.includes('цена') &&
        (headStr.includes('количество') || headStr.includes('кол-во') || headStr.includes('контракт')))
    ) {
      tradesTables.push(tbl);
    } else if (
      tName.includes('портфель ценных бумаг') ||
      tName.includes('оценка портфеля') ||
      tName.includes('срочном рынке') ||
      tName.includes('срочный рынок') ||
      tName.includes('позиции по срочным') ||
      (headStr.includes('конец периода') && (headStr.includes('рыночная стоимость') || headStr.includes('стоимость'))) ||
      (headStr.includes('рыночная цена') && headStr.includes('isin')) ||
      (headStr.includes('контракт') && headStr.includes('расчетная цена'))
    ) {
      portfolioTables.push(tbl);
    } else if (
      tName.includes('движение денежных средств') ||
      (headStr.includes('описание операции') &&
        (headStr.includes('сумма зачисления') || headStr.includes('зачисление')))
    ) {
      cashTables.push(tbl);
    } else if (
      tName.includes('выплат') ||
      tName.includes('дивиденд') ||
      tName.includes('купон')
    ) {
      if (headStr.includes('дата') && (headStr.includes('сумма') || headStr.includes('выплат'))) {
        dividendTables.push(tbl);
      }
    }
  }

  // 0. Parse "Справочник Ценных Бумаг" first for authoritative ISIN -> Exchange Ticker mapping
  for (const tbl of directoryTables) {
    let hIdx = 0;
    for (let i = 0; i < Math.min(4, tbl.matrix.length); i++) {
      const s = tbl.matrix[i].join(' ').toLowerCase();
      if (s.includes('наименование') && (s.includes('код') || s.includes('isin'))) {
        hIdx = i;
        break;
      }
    }
    const { headers, dataStartIdx } = flattenTableHeaders(tbl.matrix, hIdx);
    const colName = findHeaderCol(headers, [/наименование/i, /эмитент/i]);
    const colCode = findHeaderCol(headers, [/^код$/i, /код\s*цб/i, /тикер/i], [/isin/i]);
    const colIsin = findHeaderCol(headers, [/isin/i]);
    const colKind = findHeaderCol(headers, [/вид/i, /категория/i, /тип/i]);

    for (let r = dataStartIdx; r < tbl.matrix.length; r++) {
      const row = tbl.matrix[r];
      if (isSummaryOrSectionRow(row)) continue;
      const code = colCode >= 0 ? (row[colCode] ?? '').trim().toUpperCase() : '';
      const isin = colIsin >= 0 ? (row[colIsin] ?? '').trim().toUpperCase() : '';
      const name = colName >= 0 ? (row[colName] ?? '').trim() : '';
      const kind = colKind >= 0 ? (row[colKind] ?? '').trim() : '';
      if (code && /^[A-Z0-9_-]{2,14}$/.test(code)) {
        const assetClass = normalizeAssetClass(kind, code, name);
        const info = { ticker: code, name: name || code, assetClass };
        isinMap.set(code, info);
        if (isin) isinMap.set(isin, info);
      }
    }
  }

  // 1. Parse Portfolio Snapshot Table & Futures Market Table to build ISIN/Name -> Ticker map & capture Market Prices + Period VM
  interface SnapshotPosition {
    ticker: string;
    name: string;
    assetClass: AssetClass;
    currency: CurrencyCode;
    hasStartCol: boolean;
    startQty: number;
    startPrice: number;
    startValue: number;
    endQty: number;
    endPrice: number;
    endValue: number;
  }
  const snapshotMap = new Map<string, SnapshotPosition>();
  const futuresSummaryVmByTicker = new Map<string, number>();

  for (const tbl of portfolioTables) {
    let hIdx = 0;
    for (let i = 0; i < Math.min(5, tbl.matrix.length); i++) {
      const s = tbl.matrix[i].join(' ').toLowerCase();
      if (s.includes('наименование') || s.includes('isin') || s.includes('конец периода') || s.includes('контракт')) {
        hIdx = i;
        break;
      }
    }
    const { headers, dataStartIdx } = flattenTableHeaders(tbl.matrix, hIdx);

    const colName = findHeaderCol(headers, [
      /наименование\s*контракт/i,
      /наименование/i,
      /бумага/i,
      /базовый\s*актив/i,
      /инструмент/i,
      /^контракт$/i,
    ]);
    const colIsin = findHeaderCol(headers, [
      /код\s*контракт/i,
      /обозначение/i,
      /код\s*инструмент/i,
      /isin/i,
      /код\s*цб/i,
      /тикер/i,
      /серия/i,
      /контракт/i,
    ]);
    const colCurr = findHeaderCol(headers, [/валюта\s*рыночной/i, /валюта\s*цены/i, /валюта/i]);

    const colStartQty = findHeaderCol(headers, [/начало.*кол/i, /на\s*начало.*шт/i]);
    const colStartPrice = findHeaderCol(headers, [/начало.*цена/i]);
    const colStartVal = findHeaderCol(headers, [/начало.*стоимост/i]);
    const colStartNkd = findHeaderCol(headers, [/начало.*нкд/i, /нкд.*начал/i]);

    const colEndQty = findHeaderCol(
      headers,
      [/конец.*кол/i, /на\s*конец.*шт/i, /количество/i, /кол-во/i, /позиция/i],
      [/начало/i, /изменен/i, /планов/i]
    );
    const colEndPrice = findHeaderCol(
      headers,
      [/конец.*рыночная\s*цена/i, /конец.*цена/i, /рыночная\s*цена/i, /расчетная\s*цена/i, /котировка/i],
      [/начало/i, /изменен/i, /планов/i, /валюта/i]
    );
    const colEndVal = findHeaderCol(
      headers,
      [/конец.*рыночная\s*стоимость/i, /конец.*стоимость/i, /рыночная\s*стоимость/i],
      [/начало/i, /изменен/i, /планов/i]
    );
    const colEndNkd = findHeaderCol(headers, [/конец.*нкд/i, /нкд.*конец/i, /^нкд$/i], [/начало/i, /изменен/i]);
    const colPeriodVm = findHeaderCol(
      headers,
      [/вариационная\s*маржа\s*за\s*отчетный/i, /^вариационная\s*маржа/i],
      [/планов/i]
    );

    for (let r = dataStartIdx; r < tbl.matrix.length; r++) {
      const row = tbl.matrix[r];
      if (isSummaryOrSectionRow(row)) continue;

      const rawName = colName >= 0 ? row[colName] ?? '' : '';
      const rawIsin = colIsin >= 0 ? row[colIsin] ?? '' : '';
      if (!rawName && !rawIsin) continue;
      const rowJoined = row.join(' ').toLowerCase();
      if (rowJoined.includes('репо') || rowJoined.includes('repo')) continue;

      const resolved = resolveSberSecurity(rawIsin, rawName, isinMap);
      const currency = normalizeCurrency(colCurr >= 0 ? row[colCurr] : 'RUB');

      // Capture period Variation Margin from "Срочный рынок" table (even if start/end qty == 0)
      if (colPeriodVm >= 0) {
        const vmVal = parseNumber(row[colPeriodVm]);
        if (Math.abs(vmVal) > 1e-6) {
          futuresSummaryVmByTicker.set(
            resolved.ticker,
            (futuresSummaryVmByTicker.get(resolved.ticker) ?? 0) + vmVal
          );
        }
      }

      // Preserve sign on quantities so short positions remain negative
      const startQty = parseNumber(colStartQty >= 0 ? row[colStartQty] : 0);
      const startPriceRaw = Math.abs(parseNumber(colStartPrice >= 0 ? row[colStartPrice] : 0));
      const startNkd = Math.abs(parseNumber(colStartNkd >= 0 ? row[colStartNkd] : 0));
      const startValue = Math.abs(parseNumber(colStartVal >= 0 ? row[colStartVal] : 0)) + startNkd;

      const endQty = parseNumber(colEndQty >= 0 ? row[colEndQty] : 0);
      const endPriceRaw = Math.abs(parseNumber(colEndPrice >= 0 ? row[colEndPrice] : 0));
      const endNkd = Math.abs(parseNumber(colEndNkd >= 0 ? row[colEndNkd] : 0));
      const endValue = Math.abs(parseNumber(colEndVal >= 0 ? row[colEndVal] : 0)) + endNkd;

      if (Math.abs(startQty) < 1e-8 && Math.abs(endQty) < 1e-8) continue;

      const absEndQty = Math.abs(endQty);
      const absStartQty = Math.abs(startQty);

      // Normalize bond percentage price ONLY for bonds (e.g. par 1000, price 57.2% -> 572.4 RUB + NKD)
      let endPrice = endPriceRaw;
      if (absEndQty > 0 && endValue > 0) {
        const impliedUnit = endValue / absEndQty;
        if (
          endPrice <= 0 ||
          resolved.assetClass === 'Облигации' && (endNkd > 0 || Math.abs(impliedUnit / Math.max(endPrice, 0.0001) - 10) < 3)
        ) {
          endPrice = impliedUnit;
        }
      }
      let startPrice = startPriceRaw;
      if (absStartQty > 0 && startValue > 0) {
        const impliedStart = startValue / absStartQty;
        if (
          startPrice <= 0 ||
          resolved.assetClass === 'Облигации' && (startNkd > 0 || Math.abs(impliedStart / Math.max(startPrice, 0.0001) - 10) < 3)
        ) {
          startPrice = impliedStart;
        }
      }

      if (endPrice > 0) {
        marketPrices[resolved.ticker] = endPrice;
      }

      if (!snapshotMap.has(resolved.ticker)) {
        positionsCount++;
        snapshotMap.set(resolved.ticker, {
          ticker: resolved.ticker,
          name: resolved.name,
          assetClass: resolved.assetClass,
          currency,
          hasStartCol: colStartQty >= 0,
          startQty,
          startPrice: startPrice || endPrice,
          startValue,
          endQty,
          endPrice,
          endValue,
        });
      }
    }
  }
  const snapshotPositions = Array.from(snapshotMap.values());

  // 2. Parse Trades Tables ("Сделки купли/продажи ценных бумаг" & "Срочные сделки")
  const netTradedQtyByTicker = new Map<string, number>();
  let totalTradeCommissions = 0;

  for (const tbl of tradesTables) {
    let hIdx = 0;
    for (let i = 0; i < Math.min(5, tbl.matrix.length); i++) {
      const s = tbl.matrix[i].join(' ').toLowerCase();
      if (s.includes('дата') && (s.includes('вид') || s.includes('цена') || s.includes('наименование'))) {
        hIdx = i;
        break;
      }
    }
    const { headers, dataStartIdx } = flattenTableHeaders(tbl.matrix, hIdx);

    const colDate = findHeaderCol(headers, [/дата\s*заключ/i, /дата\s*сделк/i, /дата/i]);
    const colSettleDate = findHeaderCol(headers, [/дата\s*расчет/i, /дата\s*поставк/i]);
    const colName = findHeaderCol(headers, [
      /наименование\s*контракт/i,
      /наименование/i,
      /бумага/i,
      /базовый\s*актив/i,
      /инструмент/i,
      /^контракт$/i,
    ]);
    const colCode = findHeaderCol(headers, [
      /код\s*контракт/i,
      /обозначение/i,
      /код\s*инструмент/i,
      /код\s*цб/i,
      /isin/i,
      /тикер/i,
      /серия/i,
      /контракт/i,
    ]);
    const colCurr = findHeaderCol(headers, [/валюта\s*расч/i, /валюта\s*цены/i, /валюта/i]);
    const colType = findHeaderCol(headers, [/вид\s*операц/i, /^вид$/i, /операция/i, /направлен/i, /тип/i], [/контракт/i]);
    const colQty = findHeaderCol(headers, [/количество/i, /кол-во/i, /шт/i, /лотов/i, /контракт/i], [/код|наимен|номер|вид/i]);
    const colPrice = findHeaderCol(headers, [/цена/i, /котировка/i], [/рыночная/i]);
    const colAmount = findHeaderCol(headers, [/сумма\s*сделки/i, /^сумма$/i, /сумма\s*без\s*нкд/i, /объем/i, /стоимость/i, /сумма/i], [/комисс/i]);
    const colCommBroker = findHeaderCol(headers, [/комиссия\s*брокера/i, /комиссия\s*брок/i]);
    const colCommExch = findHeaderCol(headers, [/комиссия\s*биржи/i, /комиссия\s*торг/i, /биржевой\s*сбор/i]);
    const colCommGeneric = findHeaderCol(headers, [/комиссия/i, /сбор/i]);

    for (let r = dataStartIdx; r < tbl.matrix.length; r++) {
      const row = tbl.matrix[r];
      if (isSummaryOrSectionRow(row)) continue;

      const rawDate = colDate >= 0 ? row[colDate] ?? '' : '';
      if (!/\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2}/.test(rawDate)) continue;

      const rawSettleDate = colSettleDate >= 0 ? row[colSettleDate] ?? '' : '';
      const hasSettleDate = /\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2}/.test(rawSettleDate);
      const settleIsoDate = hasSettleDate ? parseDateToISO(rawSettleDate) : '';

      const rawName = colName >= 0 ? row[colName] ?? '' : '';
      const rawCode = colCode >= 0 ? row[colCode] ?? '' : '';
      const rawType = colType >= 0 ? row[colType] ?? '' : '';

      const rawRowText = row.join(' ').toLowerCase();
      if (rawRowText.includes('репо') || rawRowText.includes('repo')) continue;

      const typeLower = rawType.toLowerCase();
      const isSell = typeLower.includes('продаж') || typeLower.includes('sell');
      const txType = isSell ? 'sell' : 'buy';

      const qty = Math.abs(parseNumber(colQty >= 0 ? row[colQty] : 0));
      const priceRaw = Math.abs(parseNumber(colPrice >= 0 ? row[colPrice] : 0));
      const amountRaw = Math.abs(parseNumber(colAmount >= 0 ? row[colAmount] : 0));

      if (qty === 0 && amountRaw === 0) continue;

      const resolved = resolveSberSecurity(rawCode, rawName, isinMap);
      const currency = normalizeCurrency(colCurr >= 0 ? row[colCurr] : 'RUB');

      let unitPrice = priceRaw;
      if (qty > 0 && amountRaw > 0) {
        const impliedUnit = amountRaw / qty;
        if (unitPrice <= 0) {
          unitPrice = impliedUnit;
        } else if (
          resolved.assetClass === 'Облигации' &&
          Math.abs(impliedUnit / Math.max(unitPrice, 0.0001) - 10) < 3
        ) {
          unitPrice = impliedUnit;
        } else if (resolved.assetClass === 'Фьючерсы') {
          unitPrice = impliedUnit;
        }
      }
      const amount = amountRaw || qty * unitPrice;

      const isoDate = parseDateToISO(rawDate);
      if (!reportStartDate || isoDate < reportStartDate) reportStartDate = isoDate;
      if (!reportEndDate || isoDate > reportEndDate) reportEndDate = isoDate;

      const isUnsettledCommission =
        Boolean(reportEndDate) && Boolean(settleIsoDate) && settleIsoDate > reportEndDate;

      let commission = 0;
      if (!isUnsettledCommission) {
        if (colCommBroker >= 0 || colCommExch >= 0) {
          commission += Math.abs(parseNumber(colCommBroker >= 0 ? row[colCommBroker] : 0));
          commission += Math.abs(parseNumber(colCommExch >= 0 ? row[colCommExch] : 0));
        } else if (colCommGeneric >= 0) {
          commission += Math.abs(parseNumber(row[colCommGeneric]));
        }
      }
      totalTradeCommissions += commission;

      const delta = txType === 'buy' ? qty : -qty;
      netTradedQtyByTicker.set(
        resolved.ticker,
        (netTradedQtyByTicker.get(resolved.ticker) ?? 0) + delta
      );

      transactions.push({
        id: genId('sb_tr'),
        date: isoDate,
        ticker: resolved.ticker,
        name: resolved.name,
        isin: /^[A-Z]{2}[A-Z0-9]{10}$/i.test(rawCode) ? rawCode.toUpperCase() : undefined,
        assetClass: resolved.assetClass,
        type: txType,
        quantity: qty,
        price: unitPrice,
        amount,
        commission,
        tax: 0,
        currency,
        marketPrice: marketPrices[resolved.ticker],
      });
      tradesCount++;
    }
  }

  // 3. Reconcile Opening Positions from "Портфель Ценных Бумаг" & "Срочный рынок"
  const openingDate = reportStartDate || new Date().toISOString().slice(0, 10);
  for (const pos of snapshotPositions) {
    const netTraded = netTradedQtyByTicker.get(pos.ticker) ?? 0;
    const impliedStartQty = pos.hasStartCol ? pos.startQty : pos.endQty - netTraded;

    if (Math.abs(impliedStartQty) > 1e-6) {
      const openPrice = pos.startPrice > 0 ? pos.startPrice : pos.endPrice;
      const absQty = Math.abs(impliedStartQty);
      transactions.push({
        id: genId('sb_open'),
        date: openingDate,
        ticker: pos.ticker,
        name: pos.name,
        assetClass: pos.assetClass,
        type: impliedStartQty > 0 ? 'buy' : 'sell',
        quantity: absQty,
        price: openPrice,
        amount: absQty * openPrice,
        commission: 0,
        tax: 0,
        currency: pos.currency,
        marketPrice: pos.endPrice > 0 ? pos.endPrice : undefined,
        notes: 'Входящий остаток на начало периода',
      });
      openingPositionsCount++;
    }
  }

  // 3b. Extract Opening & Ending Cash Balances across ALL markets & currencies
  const openingCashByCurr = new Map<CurrencyCode, number>();
  const endingCashByCurr = new Map<CurrencyCode, number>();

  const parseCashSummaryPass = (mode: 'detailed' | 'fallback') => {
    for (const tbl of cashSummaryTables) {
      let hIdx = 0;
      for (let i = 0; i < Math.min(4, tbl.matrix.length); i++) {
        const s = tbl.matrix[i].join(' ').toLowerCase();
        if (s.includes('описание') || s.includes('торговая площадка')) {
          hIdx = i;
          break;
        }
      }
      const { headers, dataStartIdx } = flattenTableHeaders(tbl.matrix, hIdx);
      const colDesc = findHeaderCol(headers, [/описание/i, /торговая\s*площадка/i]);
      const colCurr = findHeaderCol(headers, [/валюта/i]);
      const colStartSum = findHeaderCol(headers, [/^начало\s*периода$/i, /начало\s*периода/i, /^сумма$/i], [/курс/i]);
      const colEndSum = findHeaderCol(
        headers,
        [/^конец\s*периода$/i, /конец\s*периода/i, /^исходящий/i],
        [/планов/i, /курс/i]
      );

      const isDetailedTable = colStartSum >= 0 && colEndSum >= 0;
      if (mode === 'detailed' && !isDetailedTable) continue;
      if (mode === 'fallback' && isDetailedTable) continue;

      for (let r = dataStartIdx; r < tbl.matrix.length; r++) {
        const row = tbl.matrix[r];
        if (isSummaryOrSectionRow(row)) continue;
        const desc = colDesc >= 0 ? (row[colDesc] ?? '').trim() : '';
        const descLower = desc.toLowerCase();
        const curr = normalizeCurrency(colCurr >= 0 ? row[colCurr] : 'RUB');

        if (isDetailedTable) {
          // Detailed "Денежные средства" table: sum ALL market rows per currency
          const openAmt = parseNumber(row[colStartSum]);
          const closeAmt = parseNumber(row[colEndSum]);
          openingCashByCurr.set(curr, (openingCashByCurr.get(curr) ?? 0) + openAmt);
          endingCashByCurr.set(curr, (endingCashByCurr.get(curr) ?? 0) + closeAmt);
        } else {
          // Fallback summary table ("Сводная информация по движению денежных средств")
          if (descLower.includes('входящий остаток')) {
            const amt = parseNumber(colStartSum >= 0 ? row[colStartSum] : 0);
            openingCashByCurr.set(curr, (openingCashByCurr.get(curr) ?? 0) + amt);
          } else if (descLower.includes('исходящий остаток')) {
            const amt = parseNumber(colStartSum >= 0 ? row[colStartSum] : 0);
            endingCashByCurr.set(curr, (endingCashByCurr.get(curr) ?? 0) + amt);
          }
        }
      }
    }
  };

  parseCashSummaryPass('detailed');
  if (openingCashByCurr.size === 0 && endingCashByCurr.size === 0) {
    parseCashSummaryPass('fallback');
  }

  // Fallback to "Оценка активов, руб." if cashSummaryTables yielded nothing
  if (openingCashByCurr.size === 0 && endingCashByCurr.size === 0 && assetSummaryTables.length > 0) {
    for (const tbl of assetSummaryTables) {
      let hIdx = 0;
      for (let i = 0; i < Math.min(4, tbl.matrix.length); i++) {
        const s = tbl.matrix[i].join(' ').toLowerCase();
        if (s.includes('торговая площадка') || s.includes('денежные средства')) {
          hIdx = i;
          break;
        }
      }
      const { headers, dataStartIdx } = flattenTableHeaders(tbl.matrix, hIdx);
      const colStartCash = findHeaderCol(headers, [/начало.*денежные\s*средства/i]);
      const colEndCash = findHeaderCol(headers, [/конец.*денежные\s*средства/i]);
      if (colStartCash < 0 && colEndCash < 0) continue;

      for (let r = dataStartIdx; r < tbl.matrix.length; r++) {
        const row = tbl.matrix[r];
        if (isSummaryOrSectionRow(row)) continue;
        if (colStartCash >= 0) {
          openingCashByCurr.set('RUB', (openingCashByCurr.get('RUB') ?? 0) + parseNumber(row[colStartCash]));
        }
        if (colEndCash >= 0) {
          endingCashByCurr.set('RUB', (endingCashByCurr.get('RUB') ?? 0) + parseNumber(row[colEndCash]));
        }
      }
    }
  }

  const cashCurrencies = new Set([...openingCashByCurr.keys(), ...endingCashByCurr.keys()]);
  for (const curr of cashCurrencies) {
    const openAmt = openingCashByCurr.get(curr) ?? 0;
    const endAmt = endingCashByCurr.get(curr) ?? 0;
    if (Math.abs(openAmt) > 0.01 || (curr === 'RUB' && Math.abs(endAmt) > 0.01)) {
      transactions.push({
        id: genId('sb_cash_open'),
        date: openingDate,
        ticker: 'CASH',
        name: 'Денежные средства (входящий остаток)',
        assetClass: 'Валюта',
        type: 'deposit',
        quantity: 0,
        price: 0,
        amount: Math.max(0, openAmt),
        commission: 0,
        tax: 0,
        currency: curr,
        notes: 'Входящий остаток денежных средств',
      });
    }
  }

  // 4. Parse Dedicated Dividend/Coupon Tables (if present)
  for (const tbl of dividendTables) {
    let hIdx = 0;
    for (let i = 0; i < Math.min(5, tbl.matrix.length); i++) {
      const s = tbl.matrix[i].join(' ').toLowerCase();
      if (s.includes('дата') && (s.includes('сумма') || s.includes('выплат'))) {
        hIdx = i;
        break;
      }
    }
    const { headers, dataStartIdx } = flattenTableHeaders(tbl.matrix, hIdx);
    const colDate = findHeaderCol(headers, [/дата/i]);
    const colName = findHeaderCol(headers, [/наименование/i, /эмитент/i, /описание/i, /бумага/i]);
    const colCode = findHeaderCol(headers, [/isin/i, /код/i, /тикер/i]);
    const colCurr = findHeaderCol(headers, [/валюта/i]);
    const colAmt = findHeaderCol(headers, [/сумма\s*к\s*выплат/i, /сумма\s*начислен/i, /сумма/i], [/налог/i]);
    const colTax = findHeaderCol(headers, [/налог/i, /ндфл/i]);

    for (let r = dataStartIdx; r < tbl.matrix.length; r++) {
      const row = tbl.matrix[r];
      if (isSummaryOrSectionRow(row)) continue;
      const rawDate = colDate >= 0 ? row[colDate] ?? '' : '';
      if (!/\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2}/.test(rawDate)) continue;

      const rawName = colName >= 0 ? row[colName] ?? '' : '';
      const rawCode = colCode >= 0 ? row[colCode] ?? '' : '';
      const amt = Math.abs(parseNumber(colAmt >= 0 ? row[colAmt] : 0));
      const tax = Math.abs(parseNumber(colTax >= 0 ? row[colTax] : 0));
      if (amt === 0) continue;

      const resolved = resolveSberSecurity(rawCode, rawName, isinMap);
      const isCoupon =
        resolved.assetClass === 'Облигации' || /купон|офз/i.test(rawName);

      transactions.push({
        id: genId('sb_div'),
        date: parseDateToISO(rawDate),
        ticker: resolved.ticker,
        name: resolved.name,
        assetClass: resolved.assetClass,
        type: isCoupon ? 'coupon' : 'dividend',
        quantity: 0,
        price: 0,
        amount: amt,
        commission: 0,
        tax,
        currency: normalizeCurrency(colCurr >= 0 ? row[colCurr] : 'RUB'),
      });
      cashFlowsCount++;
    }
  }

  // 5. Parse Cash Flow Table ("Движение денежных средств за период") for Variation Margin, Dividends, Coupons, Fees, Taxes
  const alreadyHasDividends = cashFlowsCount > 0;
  const vmTickersFromCashFlow = new Set<string>();

  for (const tbl of cashTables) {
    let hIdx = 0;
    for (let i = 0; i < Math.min(5, tbl.matrix.length); i++) {
      const s = tbl.matrix[i].join(' ').toLowerCase();
      if (s.includes('дата') && (s.includes('описание') || s.includes('содержание'))) {
        hIdx = i;
        break;
      }
    }
    const { headers, dataStartIdx } = flattenTableHeaders(tbl.matrix, hIdx);

    const colDate = findHeaderCol(headers, [/дата/i]);
    const colDesc = findHeaderCol(headers, [/описание/i, /содержание/i, /комментар/i, /назначен/i]);
    const colCurr = findHeaderCol(headers, [/валюта/i]);
    const colCredit = findHeaderCol(headers, [/зачислен/i, /приход/i, /поступлен/i]);
    const colDebit = findHeaderCol(headers, [/списан/i, /расход/i]);

    for (let r = dataStartIdx; r < tbl.matrix.length; r++) {
      const row = tbl.matrix[r];
      if (isSummaryOrSectionRow(row)) continue;

      const rawDate = colDate >= 0 ? row[colDate] ?? '' : '';
      if (!/\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2}/.test(rawDate)) continue;

      const desc = colDesc >= 0 ? (row[colDesc] ?? '').trim() : '';
      const descLower = desc.toLowerCase();
      const credit = Math.abs(parseNumber(colCredit >= 0 ? row[colCredit] : 0));
      const debit = Math.abs(parseNumber(colDebit >= 0 ? row[colDebit] : 0));
      const currency = normalizeCurrency(colCurr >= 0 ? row[colCurr] : 'RUB');
      const isoDate = parseDateToISO(rawDate);

      const isinMatch = desc.match(/\b([A-Z]{2}[A-Z0-9]{10})\b/);
      const isinCode = isinMatch ? isinMatch[1] : '';

      // 5a. Futures Variation Margin ("Зачисление/Списание вариационной маржи по <TICKER>")
      if (descLower.includes('вариационной марж') || descLower.includes('вариационная марж')) {
        const netVm = credit - debit;
        if (Math.abs(netVm) > 1e-6) {
          const futTicker = extractFuturesTicker(desc);
          const resolved = resolveSberSecurity(futTicker ?? isinCode, desc, isinMap);
          vmTickersFromCashFlow.add(resolved.ticker);
          transactions.push({
            id: genId('sb_vm'),
            date: isoDate,
            ticker: resolved.ticker,
            name: resolved.name === resolved.ticker ? `Фьючерс ${resolved.ticker}` : resolved.name,
            assetClass: 'Фьючерсы',
            type: 'variation_margin',
            quantity: 0,
            price: 0,
            amount: netVm,
            commission: 0,
            tax: 0,
            currency,
            notes: desc,
          });
          cashFlowsCount++;
        }
        continue;
      }

      if (!alreadyHasDividends && (descLower.includes('дивиденд') || descLower.includes('выплата дохода по акц'))) {
        if (credit > 0) {
          const resolved = resolveSberSecurity(isinCode, desc, isinMap);
          transactions.push({
            id: genId('sb_cf_div'),
            date: isoDate,
            ticker: resolved.ticker,
            name: resolved.name,
            assetClass: resolved.assetClass,
            type: 'dividend',
            quantity: 0,
            price: 0,
            amount: credit,
            commission: 0,
            tax: 0,
            currency,
          });
          cashFlowsCount++;
        }
      } else if (!alreadyHasDividends && (descLower.includes('купон') || (descLower.includes('нкд') && credit > 0 && !descLower.includes('сделк')))) {
        if (credit > 0) {
          const resolved = resolveSberSecurity(isinCode, desc, isinMap);
          transactions.push({
            id: genId('sb_cf_coup'),
            date: isoDate,
            ticker: resolved.ticker,
            name: resolved.name,
            assetClass: 'Облигации',
            type: 'coupon',
            quantity: 0,
            price: 0,
            amount: credit,
            commission: 0,
            tax: 0,
            currency,
          });
          cashFlowsCount++;
        }
      } else if (descLower.includes('налог') || descLower.includes('ндфл')) {
        if (debit > 0) {
          const resolved = isinCode
            ? resolveSberSecurity(isinCode, desc, isinMap)
            : { ticker: 'НДФЛ', name: 'Налог (НДФЛ)', assetClass: 'Другое' as AssetClass };
          transactions.push({
            id: genId('sb_cf_tax'),
            date: isoDate,
            ticker: resolved.ticker,
            name: desc.slice(0, 48),
            assetClass: resolved.assetClass,
            type: 'tax',
            quantity: 0,
            price: 0,
            amount: debit,
            commission: 0,
            tax: 0,
            currency,
          });
          cashFlowsCount++;
        }
      } else if (
        (descLower.includes('комиссия депозитар') ||
          descLower.includes('обслуживание') ||
          descLower.includes('плата за') ||
          descLower.includes('комиссия брокера') ||
          descLower.includes('комиссия биржи')) &&
        debit > 0
      ) {
        const isBrokerOrExchFee =
          descLower.includes('комиссия брокера') || descLower.includes('комиссия биржи');
        const refDateMatch = desc.match(/от\s+(\d{2}\.\d{2}\.\d{4})/i);
        const refIso = refDateMatch ? parseDateToISO(refDateMatch[1]) : '';
        const isPriorPeriodSettledFee = Boolean(refIso && reportStartDate && refIso < reportStartDate);

        if (!isBrokerOrExchFee || totalTradeCommissions === 0 || isPriorPeriodSettledFee) {
          transactions.push({
            id: genId('sb_cf_fee'),
            date: isoDate,
            ticker: 'КОМИССИЯ',
            name: desc.slice(0, 48),
            assetClass: 'Другое',
            type: 'commission',
            quantity: 0,
            price: 0,
            amount: debit,
            commission: 0,
            tax: 0,
            currency,
          });
          cashFlowsCount++;
        }
      } else if (
        credit > 0 &&
        !descLower.includes('сделк') &&
        !descLower.includes('репо') &&
        !descLower.includes('repo') &&
        !descLower.includes('блокиров') &&
        !/между\s*площадк|между\s*рынк|внутриброкерск/i.test(descLower) &&
        (descLower.includes('зачисление дс') ||
          descLower.includes('зачисление д/с') ||
          descLower.includes('зачисление денежн') ||
          descLower.includes('ввод дс') ||
          descLower.includes('ввод д/с') ||
          descLower.includes('ввод денежн') ||
          descLower.includes('внесение') ||
          descLower.includes('пополнение') ||
          descLower.includes('поступление дс') ||
          descLower.includes('поступление д/с') ||
          descLower.includes('поступление денежн') ||
          descLower.includes('перевод дс') ||
          descLower.includes('перевод денежн') ||
          descLower.includes('перечисление дс') ||
          descLower.includes('перечисление денежн'))
      ) {
        transactions.push({
          id: genId('sb_cf_dep'),
          date: isoDate,
          ticker: 'CASH',
          name: desc.slice(0, 64),
          assetClass: 'Валюта',
          type: 'deposit',
          quantity: 0,
          price: 0,
          amount: credit,
          commission: 0,
          tax: 0,
          currency,
          notes: desc,
        });
        cashFlowsCount++;
      } else if (
        debit > 0 &&
        !descLower.includes('сделк') &&
        !descLower.includes('репо') &&
        !descLower.includes('repo') &&
        !descLower.includes('блокиров') &&
        !/между\s*площадк|между\s*рынк|внутриброкерск/i.test(descLower) &&
        (descLower.includes('списание дс') ||
          descLower.includes('списание д/с') ||
          descLower.includes('списание денежн') ||
          descLower.includes('вывод дс') ||
          descLower.includes('вывод д/с') ||
          descLower.includes('вывод денежн') ||
          descLower.includes('возврат дс') ||
          descLower.includes('возврат денежн') ||
          descLower.includes('снятие') ||
          descLower.includes('перевод на') ||
          descLower.includes('перевод дс') ||
          descLower.includes('перевод денежн') ||
          descLower.includes('перечисление дс') ||
          descLower.includes('перечисление денежн') ||
          descLower.includes('перечисление клиент'))
      ) {
        transactions.push({
          id: genId('sb_cf_wdr'),
          date: isoDate,
          ticker: 'CASH',
          name: desc.slice(0, 64),
          assetClass: 'Валюта',
          type: 'withdrawal',
          quantity: 0,
          price: 0,
          amount: debit,
          commission: 0,
          tax: 0,
          currency,
          notes: desc,
        });
        cashFlowsCount++;
      }
    }
  }

  // Fallback: emit period VM from "Срочный рынок" table for any futures ticker missing from Cash Flow rows
  const fallbackVmDate = reportEndDate || openingDate;
  for (const [ticker, vmAmt] of futuresSummaryVmByTicker.entries()) {
    if (!vmTickersFromCashFlow.has(ticker) && Math.abs(vmAmt) > 1e-6) {
      transactions.push({
        id: genId('sb_vm_sum'),
        date: fallbackVmDate,
        ticker,
        name: `Фьючерс ${ticker}`,
        assetClass: 'Фьючерсы',
        type: 'variation_margin',
        quantity: 0,
        price: 0,
        amount: vmAmt,
        commission: 0,
        tax: 0,
        currency: 'RUB',
        notes: 'Вариационная маржа за отчётный период',
      });
      cashFlowsCount++;
    }
  }

  // Reconcile computed per-currency ending cash against broker summary ("Денежные средства -> Конец периода")
  const cashReconciliation: Record<string, number> = {};
  if (endingCashByCurr.size > 0) {
    const computedByCurr = new Map<CurrencyCode, number>();
    for (const tx of transactions) {
      const curr = tx.currency || 'RUB';
      const isOpenSec =
        tx.id.startsWith('sb_open_') || tx.notes === 'Входящий остаток на начало периода';
      let delta = 0;
      if (tx.type === 'deposit') delta = tx.amount;
      else if (tx.type === 'withdrawal') delta = -tx.amount;
      else if (tx.type === 'variation_margin' || tx.type === 'dividend' || tx.type === 'coupon') delta = tx.amount;
      else if (tx.type === 'commission' || tx.type === 'tax') delta = -tx.amount;
      else if ((tx.type === 'buy' || tx.type === 'sell') && !isOpenSec && tx.assetClass !== 'Фьючерсы') {
        delta = tx.type === 'buy' ? -tx.amount : tx.amount;
      }
      delta -= tx.commission + tx.tax;
      computedByCurr.set(curr, (computedByCurr.get(curr) ?? 0) + delta);
    }

    for (const [curr, reportedEnd] of endingCashByCurr.entries()) {
      const computedEnd = computedByCurr.get(curr) ?? 0;
      const diff = Number((reportedEnd - computedEnd).toFixed(2));
      if (Math.abs(diff) > 0.01) {
        cashReconciliation[curr] = diff;
      }
    }
  }

  if (transactions.length === 0) return null;

  return {
    transactions,
    marketPrices,
    cashReconciliation: Object.keys(cashReconciliation).length > 0 ? cashReconciliation : undefined,
    summary: {
      tradesCount,
      cashFlowsCount,
      positionsCount,
      openingPositionsCount,
      reportEndDate: reportEndDate || undefined,
    },
  };
}
