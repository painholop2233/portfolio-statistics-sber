import * as XLSX from 'xlsx';
import type {
  AssetClass,
  ColumnMapping,
  CurrencyCode,
  ParsedTransaction,
  RawParsedSheet,
  TransactionType,
} from '../types/portfolio';
import {
  extractFuturesTicker,
  flattenTableHeaders,
  isLikelySberbankReport,
  parseSberbankReport,
} from './sberParser';

function genId(prefix = 'tx'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export function parseNumber(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (!raw) return 0;
  let str = String(raw).trim();
  if (!str || str === '-' || str === '—' || str === 'N/A') return 0;

  let negative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    negative = true;
    str = str.slice(1, -1).trim();
  }

  // Normalize minus sign and remove currency symbols
  str = str.replace(/[−]/g, '-').replace(/[₽$€£¥%]/g, '').trim();
  if (str.startsWith('-')) {
    negative = true;
  }

  // Extract the first coherent number (supporting space/nbsp thousands like "1 234 567,89" or "1,234.56")
  const numMatch = str.match(
    /[+-]?\s*(?:\d{1,3}(?:[\s\u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)*)/
  );
  if (!numMatch) return 0;

  let token = numMatch[0].replace(/[\s\u00A0\u202F+]/g, '');
  if (!token) return 0;

  // Handle both comma and dot
  const lastComma = token.lastIndexOf(',');
  const lastDot = token.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      // 1.234,56 -> 1234.56
      token = token.replace(/\./g, '').replace(',', '.');
    } else {
      // 1,234.56 -> 1234.56
      token = token.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    // 1234,56 -> 1234.56
    token = token.replace(',', '.');
  }

  const parsed = parseFloat(token);
  if (!Number.isFinite(parsed)) return 0;
  return negative && parsed > 0 ? -parsed : parsed;
}

export function parseDateToISO(raw: unknown): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number' && raw > 25000 && raw < 70000) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569);
    const date = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString().slice(0, 10);
    }
  }
  const str = String(raw ?? '').trim();
  if (!str) return new Date().toISOString().slice(0, 10);

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD.MM.YYYY or DD/MM/YYYY
  const ruMatch = str.match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/);
  if (ruMatch) {
    const [, d, m, yRaw] = ruMatch;
    const y = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const fallback = new Date(str);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export function normalizeCurrency(raw: string | undefined): CurrencyCode {
  if (!raw) return 'RUB';
  const clean = raw.trim().toUpperCase();
  if (clean.includes('RUB') || clean.includes('RUR') || clean.includes('РУБ') || clean === '₽') return 'RUB';
  if (clean.includes('USD') || clean.includes('ДОЛ') || clean === '$') return 'USD';
  if (clean.includes('EUR') || clean.includes('ЕВРО') || clean === '€') return 'EUR';
  if (clean.includes('CNY') || clean.includes('ЮАН')) return 'CNY';
  if (clean.includes('HKD') || clean.includes('ГОНК')) return 'HKD';
  if (/^[A-Z]{3}$/.test(clean)) return clean;
  return 'RUB';
}

export function normalizeTxType(raw: string | undefined, qty = 0, amount = 0): TransactionType {
  const s = (raw ?? '').trim().toLowerCase();
  if (
    s.includes('покуп') ||
    s.includes('buy') ||
    s.includes('приобрет') ||
    s === 'b' ||
    s.includes('long')
  ) {
    return 'buy';
  }
  if (
    s.includes('продаж') ||
    s.includes('sell') ||
    s.includes('реализ') ||
    s === 's' ||
    s.includes('short')
  ) {
    return 'sell';
  }
  if (s.includes('дивиденд') || s.includes('dividend') || s.includes('выплата дивидендов')) {
    return 'dividend';
  }
  if (s.includes('купон') || s.includes('coupon') || s.includes('нkd') || s.includes('нкд')) {
    return 'coupon';
  }
  if (s.includes('налог') || s.includes('tax') || s.includes('ндфл') || s.includes('withholding')) {
    return 'tax';
  }
  if (s.includes('комисс') || s.includes('commission') || s.includes('fee') || s.includes('сбор')) {
    return 'commission';
  }
  if (s.includes('пополн') || s.includes('зачисл') || s.includes('deposit') || s.includes('ввод')) {
    return 'deposit';
  }
  if (s.includes('вывод') || s.includes('списан') || s.includes('withdrawal')) {
    return 'withdrawal';
  }
  if (qty < 0) return 'sell';
  if (qty > 0 && amount !== 0) return 'buy';
  return 'buy';
}

export function normalizeAssetClass(raw: string | undefined, ticker = '', name = ''): AssetClass {
  const combined = `${raw ?? ''} ${ticker} ${name}`;
  const s = combined.toLowerCase();
  if (
    s.includes('фьючерс') ||
    s.includes('futures') ||
    s.includes('срочн') ||
    s.includes('forts') ||
    Boolean(extractFuturesTicker(combined))
  ) {
    return 'Фьючерсы';
  }
  if (
    s.includes('etf') ||
    s.includes('фонд') ||
    s.includes('бпиф') ||
    s.includes('пиф') ||
    s.includes('sbmx') ||
    s.includes('tmos') ||
    s.includes('lqdt') ||
    s.includes('spy') ||
    s.includes('qqq') ||
    s.includes('voo') ||
    s.includes('schd')
  ) {
    return 'ETF / Фонды';
  }
  if (
    s.includes('облигац') ||
    s.includes('офз') ||
    s.includes('bond') ||
    s.includes('su26') ||
    s.includes('su29')
  ) {
    return 'Облигации';
  }
  if (
    s.includes('валют') ||
    s.includes('forex') ||
    s.includes('usd000') ||
    s.includes('eur_rub') ||
    s.includes('cnyrub')
  ) {
    return 'Валюта';
  }
  if (s.includes('акци') || s.includes('stock') || s.includes('equity') || s.includes('shares')) {
    return 'Акции';
  }
  return ticker ? 'Акции' : 'Другое';
}

function decodeTextBuffer(buffer: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  const replacementCount = (utf8.match(/\uFFFD/g) || []).length;
  if (replacementCount > 2) {
    try {
      return new TextDecoder('windows-1251').decode(buffer);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function decodeHtmlBuffer(buffer: ArrayBuffer): string {
  const latin1Head = new TextDecoder('latin1').decode(buffer.slice(0, 4096)).toLowerCase();
  const charsetMatch = latin1Head.match(/charset\s*=\s*["']?\s*([a-z0-9_-]+)/i);
  const declared = charsetMatch?.[1]?.toLowerCase();

  if (declared && (declared.includes('1251') || declared === 'cp1251')) {
    try {
      return new TextDecoder('windows-1251').decode(buffer);
    } catch {
      return decodeTextBuffer(buffer);
    }
  }
  if (declared && declared.includes('koi8')) {
    try {
      return new TextDecoder('koi8-r').decode(buffer);
    } catch {
      return decodeTextBuffer(buffer);
    }
  }
  return decodeTextBuffer(buffer);
}

interface ExtractedHtmlTable {
  name: string;
  matrix: string[][];
  score: number;
}

function htmlTableToMatrix(table: HTMLTableElement): string[][] {
  const matrix: string[][] = [];
  const rows = Array.from(table.rows);

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    if (!matrix[rIdx]) matrix[rIdx] = [];
    const cells = Array.from(rows[rIdx].cells);
    let colCursor = 0;

    for (const cell of cells) {
      while (matrix[rIdx][colCursor] !== undefined) {
        colCursor++;
      }
      const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
      const rowSpan = Math.max(1, Math.min(20, cell.rowSpan || 1));
      const colSpan = Math.max(1, Math.min(20, cell.colSpan || 1));

      for (let rs = 0; rs < rowSpan; rs++) {
        const targetRow = rIdx + rs;
        if (!matrix[targetRow]) matrix[targetRow] = [];
        for (let cs = 0; cs < colSpan; cs++) {
          matrix[targetRow][colCursor + cs] = rs === 0 && cs === 0 ? text : '';
        }
      }
      colCursor += colSpan;
    }
  }

  return matrix
    .map((row) => row.map((c) => c ?? ''))
    .filter((row) => row.some((c) => c !== ''));
}

function findTableTitle(table: HTMLTableElement, index: number, rowCount: number): string {
  const caption = table.querySelector('caption')?.textContent?.replace(/\s+/g, ' ').trim();
  if (caption) return caption.slice(0, 48);

  let prev: Element | null = table.previousElementSibling;
  let steps = 0;
  while (prev && steps < 4) {
    const txt = (prev.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (txt && txt.length >= 3 && txt.length <= 80 && !prev.querySelector('table')) {
      return txt.slice(0, 48);
    }
    prev = prev.previousElementSibling;
    steps++;
  }

  return `Таблица ${index + 1} (${rowCount} стр.)`;
}

function scoreMatrixAsTradesTable(matrix: string[][]): number {
  if (matrix.length < 2) return -1;
  const headerIdx = findHeaderRowIndex(matrix);
  const headers = matrix[headerIdx] || [];
  let kwMatches = 0;
  for (const h of headers) {
    const lower = h.toLowerCase();
    if (HEADER_KEYWORDS.some((kw) => lower.includes(kw))) {
      kwMatches++;
    }
  }
  if (kwMatches === 0) return matrix.length * 0.1;
  return kwMatches * 25 + Math.min(matrix.length, 200);
}

function extractHtmlTables(htmlText: string): ExtractedHtmlTable[] {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const allTables = Array.from(doc.querySelectorAll('table'));
  const results: ExtractedHtmlTable[] = [];
  const usedNames = new Set<string>();

  allTables.forEach((table, idx) => {
    // Skip outer layout tables that wrap inner tables
    if (table.querySelector('table')) return;
    const matrix = htmlTableToMatrix(table);
    const maxCols = Math.max(0, ...matrix.map((r) => r.length));
    if (matrix.length < 2 || maxCols < 3) return;

    let baseName = findTableTitle(table, idx, matrix.length);
    if (usedNames.has(baseName)) {
      baseName = `${baseName} #${idx + 1}`;
    }
    usedNames.add(baseName);

    results.push({
      name: baseName,
      matrix,
      score: scoreMatrixAsTradesTable(matrix),
    });
  });

  return results;
}

function detectDelimiter(text: string): string {
  const sampleLines = text.split(/\r?\n/).slice(0, 15).join('\n');
  const counts: Record<string, number> = {
    ';': (sampleLines.match(/;/g) || []).length,
    ',': (sampleLines.match(/,/g) || []).length,
    '\t': (sampleLines.match(/\t/g) || []).length,
  };
  let best = ';';
  let max = -1;
  for (const [delim, count] of Object.entries(counts)) {
    if (count > max) {
      max = count;
      best = delim;
    }
  }
  return best;
}

function parseDelimitedText(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

const HEADER_KEYWORDS = [
  'дата',
  'date',
  'тикер',
  'ticker',
  'symbol',
  'инструмент',
  'бумага',
  'наименование',
  'операция',
  'тип',
  'type',
  'action',
  'количество',
  'кол-во',
  'qty',
  'quantity',
  'цена',
  'price',
  'сумма',
  'amount',
  'proceeds',
  'валюта',
  'currency',
  'комиссия',
  'commission',
];

function findHeaderRowIndex(matrix: string[][]): number {
  let bestIdx = 0;
  let bestScore = -1;
  const limit = Math.min(matrix.length, 40);

  for (let i = 0; i < limit; i++) {
    const row = matrix[i];
    if (!row || row.length < 3) continue;
    let score = 0;
    for (const cell of row) {
      const lower = cell.toLowerCase();
      if (!lower) continue;
      for (const kw of HEADER_KEYWORDS) {
        if (lower.includes(kw)) {
          score += 2;
          break;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function detectBrokerFromContent(headers: string[], fileName: string, fullTextSample = ''): string {
  const joined = `${fileName} ${headers.join(' ')} ${fullTextSample}`.toLowerCase();
  if (joined.includes('interactive brokers') || (joined.includes('t. price') && joined.includes('comm/fee'))) {
    return 'Interactive Brokers';
  }
  if (joined.includes('тинькофф') || joined.includes('tinkoff') || joined.includes('т-инвестиц') || joined.includes('t-bank')) {
    return 'Т-Инвестиции';
  }
  if (joined.includes('сбер') || joined.includes('sber')) {
    return 'СберИнвестиции';
  }
  if (joined.includes('втб') || joined.includes('vtb')) {
    return 'ВТБ Мои Инвестиции';
  }
  if (joined.includes('бкс') || joined.includes('bcs')) {
    return 'БКС Мир Инвестиций';
  }
  if (joined.includes('альфа') || joined.includes('alfa')) {
    return 'Альфа-Инвестиции';
  }
  if (joined.includes('финам') || joined.includes('finam')) {
    return 'Финам';
  }
  if (joined.includes('freedom') || joined.includes('фридом')) {
    return 'Freedom Finance';
  }
  return 'Брокерский отчёт';
}

export function suggestColumnMapping(headers: string[]): {
  mapping: ColumnMapping;
  confidence: 'high' | 'medium' | 'low';
} {
  const findCol = (patterns: string[], exclude: string[] = []): number | null => {
    for (const pattern of patterns) {
      const idx = headers.findIndex((h) => {
        const lower = h.toLowerCase().trim();
        if (!lower) return false;
        if (exclude.some((ex) => lower.includes(ex))) return false;
        return lower === pattern || lower.includes(pattern);
      });
      if (idx !== -1) return idx;
    }
    return null;
  };

  const mapping: ColumnMapping = {
    date: findCol(['дата сделки', 'дата заключения', 'дата и время', 'date/time', 'trade date', 'дата', 'date', 'время']),
    ticker: findCol([
      'тикер',
      'ticker',
      'symbol',
      'код контракта',
      'обозначение контракта',
      'код инструмента',
      'код цб',
      'secid',
      'серия',
      'контракт',
    ]),
    name: findCol(
      ['наименование контракта', 'наименование', 'название', 'бумага', 'инструмент', 'базовый актив', 'контракт', 'description', 'asset', 'name'],
      ['тикер', 'код']
    ),
    type: findCol(['тип операции', 'вид операции', 'вид', 'операция', 'направление', 'type', 'action', 'side', 'купля/продажа']),
    quantity: findCol(['количество', 'кол-во', 'quantity', 'qty', 'шт', 'лоты'], ['код', 'наимен']),
    price: findCol(['цена сделки', 't. price', 'цена', 'котировка', 'price'], ['рыночная', 'текущая', 'mark']),
    amount: findCol(['сумма сделки', 'сумма', 'итого', 'proceeds', 'amount', 'total', 'объем', 'стоимость']),
    commission: findCol(['комиссия брокера', 'комиссия', 'comm/fee', 'commission', 'fee', 'сбор']),
    tax: findCol(['налог', 'ндфл', 'tax', 'withholding']),
    currency: findCol(['валюта расчетов', 'валюта цены', 'валюта', 'currency', 'curr']),
    assetClass: findCol(['класс актива', 'тип инструмента', 'категория', 'asset category', 'вид цб']),
    marketPrice: findCol(['текущая цена', 'рыночная цена', 'расчетная цена', 'mark price', 'close price', 'c. price', 'котировка']),
  };

  // Fallback if ticker missing but name exists
  if (mapping.ticker === null && mapping.name !== null) {
    mapping.ticker = mapping.name;
  }

  let matchedCore = 0;
  if (mapping.date !== null) matchedCore++;
  if (mapping.ticker !== null) matchedCore++;
  if (mapping.type !== null) matchedCore++;
  if (mapping.quantity !== null || mapping.amount !== null) matchedCore++;

  const confidence: 'high' | 'medium' | 'low' =
    matchedCore >= 4 ? 'high' : matchedCore >= 2 ? 'medium' : 'low';

  return { mapping, confidence };
}

function tryParseInteractiveBrokers(rows: string[][]): {
  transactions: ParsedTransaction[];
  marketPrices: Record<string, number>;
} | null {
  // IB Activity Statement has rows starting with section name and "Header" / "Data"
  const hasIBStructure = rows.some(
    (r) => r.length >= 4 && (r[0] === 'Trades' || r[0] === 'Сделки') && r[1] === 'Header'
  );
  if (!hasIBStructure) return null;

  const transactions: ParsedTransaction[] = [];
  const marketPrices: Record<string, number> = {};

  const sections: Record<string, { headers: string[]; data: string[][] }> = {};
  for (const row of rows) {
    if (row.length < 3) continue;
    const section = row[0];
    const kind = row[1];
    if (kind === 'Header') {
      sections[section] = { headers: row.slice(2), data: [] };
    } else if (kind === 'Data' && sections[section]) {
      sections[section].data.push(row.slice(2));
    }
  }

  // Extract Trades
  const tradesSec = sections['Trades'] || sections['Сделки'];
  if (tradesSec) {
    const h = tradesSec.headers.map((x) => x.toLowerCase());
    const idxCat = h.findIndex((x) => x.includes('asset category'));
    const idxCurr = h.findIndex((x) => x.includes('currency'));
    const idxSym = h.findIndex((x) => x.includes('symbol'));
    const idxDate = h.findIndex((x) => x.includes('date/time'));
    const idxQty = h.findIndex((x) => x.includes('quantity'));
    const idxPrice = h.findIndex((x) => x.includes('t. price'));
    const idxProc = h.findIndex((x) => x.includes('proceeds'));
    const idxComm = h.findIndex((x) => x.includes('comm/fee'));
    const idxClose = h.findIndex((x) => x.includes('c. price'));

    for (const r of tradesSec.data) {
      if (r[0]?.toLowerCase().startsWith('total') || !r[idxSym]) continue;
      const cat = idxCat >= 0 ? r[idxCat] : '';
      if (cat.toLowerCase().includes('forex')) continue;
      const qtyRaw = parseNumber(r[idxQty]);
      if (qtyRaw === 0) continue;
      const price = Math.abs(parseNumber(r[idxPrice]));
      const proceeds = Math.abs(parseNumber(r[idxProc]));
      const comm = Math.abs(parseNumber(r[idxComm]));
      const ticker = r[idxSym].trim();
      const closeP = idxClose >= 0 ? parseNumber(r[idxClose]) : 0;
      if (closeP > 0) marketPrices[ticker] = closeP;

      transactions.push({
        id: genId('ib_tr'),
        date: parseDateToISO(r[idxDate]),
        ticker,
        name: ticker,
        assetClass: normalizeAssetClass(cat, ticker),
        type: qtyRaw > 0 ? 'buy' : 'sell',
        quantity: Math.abs(qtyRaw),
        price,
        amount: proceeds || Math.abs(qtyRaw) * price,
        commission: comm,
        tax: 0,
        currency: normalizeCurrency(r[idxCurr]),
      });
    }
  }

  // Extract Dividends
  const divSec = sections['Dividends'] || sections['Дивиденды'];
  if (divSec) {
    const h = divSec.headers.map((x) => x.toLowerCase());
    const idxCurr = h.findIndex((x) => x.includes('currency'));
    const idxDate = h.findIndex((x) => x.includes('date'));
    const idxDesc = h.findIndex((x) => x.includes('description'));
    const idxAmt = h.findIndex((x) => x.includes('amount'));
    for (const r of divSec.data) {
      const desc = r[idxDesc] || '';
      if (!desc || r[0]?.toLowerCase().startsWith('total')) continue;
      const tickerMatch = desc.match(/^([A-Z0-9.]+)/);
      const ticker = tickerMatch ? tickerMatch[1] : 'DIV';
      const amt = parseNumber(r[idxAmt]);
      if (amt === 0) continue;
      transactions.push({
        id: genId('ib_div'),
        date: parseDateToISO(r[idxDate]),
        ticker,
        name: desc,
        assetClass: 'Акции',
        type: 'dividend',
        quantity: 0,
        price: 0,
        amount: Math.abs(amt),
        commission: 0,
        tax: 0,
        currency: normalizeCurrency(r[idxCurr]),
      });
    }
  }

  // Extract Open Positions for Mark Prices
  const posSec = sections['Open Positions'] || sections['Открытые позиции'];
  if (posSec) {
    const h = posSec.headers.map((x) => x.toLowerCase());
    const idxSym = h.findIndex((x) => x.includes('symbol'));
    const idxMark = h.findIndex((x) => x.includes('close price') || x.includes('mark price'));
    for (const r of posSec.data) {
      const sym = r[idxSym]?.trim();
      const mark = parseNumber(r[idxMark]);
      if (sym && mark > 0) {
        marketPrices[sym] = mark;
      }
    }
  }

  if (transactions.length === 0) return null;
  return { transactions, marketPrices };
}

export async function parseReportFile(file: File, requestedSheet?: string): Promise<RawParsedSheet> {
  const buffer = await file.arrayBuffer();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    const sheetNames = workbook.SheetNames;

    // Convert all sheets to matrices to check if this is a Sberbank multi-sheet report
    const allTables: { name: string; matrix: string[][] }[] = sheetNames.map((name) => {
      const ws = workbook.Sheets[name];
      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        raw: true,
      });
      const matrix: string[][] = rawMatrix
        .map((row) =>
          (Array.isArray(row) ? row : []).map((cell) => {
            if (cell instanceof Date) return cell.toISOString().slice(0, 10);
            return String(cell ?? '').trim();
          })
        )
        .filter((row) => row.some((c) => c !== ''));
      return { name, matrix };
    });

    const fullText = allTables
      .map((t) => `${t.name} ${t.matrix.slice(0, 12).flat().join(' ')}`)
      .join(' ');

    if (!requestedSheet && isLikelySberbankReport(allTables, `${file.name} ${fullText}`)) {
      const sber = parseSberbankReport(allTables, fullText);
      if (sber) {
        return {
          fileName: file.name,
          sheetNames: ['Весь отчёт Сбербанка', ...sheetNames],
          selectedSheet: 'Весь отчёт Сбербанка',
          headers: ['Дата', 'Тикер', 'Наименование', 'Операция', 'Кол-во', 'Цена', 'Сумма', 'Комиссия', 'Валюта'],
          rows: sber.transactions.map((t) => [
            t.date,
            t.ticker,
            t.name,
            t.type,
            String(t.quantity),
            String(t.price),
            String(t.amount),
            String(t.commission),
            t.currency,
          ]),
          detectedBroker: 'СберИнвестиции',
          suggestedMapping: {
            date: 0,
            ticker: 1,
            name: 2,
            type: 3,
            quantity: 4,
            price: 5,
            amount: 6,
            commission: 7,
            tax: null,
            currency: 8,
            assetClass: null,
            marketPrice: null,
          },
          confidence: 'high',
          preExtractedTransactions: sber.transactions,
          preExtractedMarketPrices: sber.marketPrices,
          preExtractedCashReconciliation: sber.cashReconciliation,
          parseSummary: { mode: 'sberbank', ...sber.summary },
        };
      }
    }

    // Choose the sheet with the most rows or the requested one
    let selectedSheet =
      requestedSheet && sheetNames.includes(requestedSheet) ? requestedSheet : sheetNames[0];
    if (!requestedSheet && sheetNames.length > 1) {
      let maxScore = -1;
      for (const tbl of allTables) {
        const sc = scoreMatrixAsTradesTable(tbl.matrix);
        if (sc > maxScore) {
          maxScore = sc;
          selectedSheet = tbl.name;
        }
      }
    }

    const chosenTbl = allTables.find((t) => t.name === selectedSheet) ?? allTables[0];
    const stringMatrix = chosenTbl?.matrix ?? [];

    const headerIdx = findHeaderRowIndex(stringMatrix);
    const { headers, dataStartIdx } = flattenTableHeaders(stringMatrix, headerIdx);
    const rows = stringMatrix.slice(dataStartIdx).filter((r) => r.some((c) => c !== ''));
    const { mapping, confidence } = suggestColumnMapping(headers);
    const detectedBroker = detectBrokerFromContent(headers, file.name, fullText.slice(0, 800));

    return {
      fileName: file.name,
      sheetNames: isLikelySberbankReport(allTables, `${file.name} ${fullText}`)
        ? ['Весь отчёт Сбербанка', ...sheetNames]
        : sheetNames,
      selectedSheet,
      headers,
      rows,
      detectedBroker,
      suggestedMapping: mapping,
      confidence,
    };
  }

  // HTML / HTM broker reports (Sberbank, VTB, Alfa, BCS, Finam, IBKR)
  if (ext === 'html' || ext === 'htm') {
    const htmlText = decodeHtmlBuffer(buffer);
    const tables = extractHtmlTables(htmlText);
    const bodyText = htmlText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

    if (tables.length === 0) {
      return {
        fileName: file.name,
        sheetNames: ['HTML'],
        selectedSheet: 'HTML',
        headers: [],
        rows: [],
        detectedBroker: detectBrokerFromContent([], file.name, bodyText.slice(0, 1500)),
        suggestedMapping: suggestColumnMapping([]).mapping,
        confidence: 'low',
      };
    }

    // Automatic comprehensive Sberbank multi-table extraction
    if (
      (!requestedSheet || requestedSheet === 'Весь отчёт Сбербанка') &&
      isLikelySberbankReport(tables, `${file.name} ${bodyText.slice(0, 3000)}`)
    ) {
      const sber = parseSberbankReport(tables, bodyText);
      if (sber) {
        return {
          fileName: file.name,
          sheetNames: ['Весь отчёт Сбербанка', ...tables.map((t) => t.name)],
          selectedSheet: 'Весь отчёт Сбербанка',
          headers: ['Дата', 'Тикер', 'Наименование', 'Операция', 'Кол-во', 'Цена', 'Сумма', 'Комиссия', 'Валюта'],
          rows: sber.transactions.map((t) => [
            t.date,
            t.ticker,
            t.name,
            t.type,
            String(t.quantity),
            String(t.price),
            String(t.amount),
            String(t.commission),
            t.currency,
          ]),
          detectedBroker: 'СберИнвестиции',
          suggestedMapping: {
            date: 0,
            ticker: 1,
            name: 2,
            type: 3,
            quantity: 4,
            price: 5,
            amount: 6,
            commission: 7,
            tax: null,
            currency: 8,
            assetClass: null,
            marketPrice: null,
          },
          confidence: 'high',
          preExtractedTransactions: sber.transactions,
          preExtractedMarketPrices: sber.marketPrices,
          preExtractedCashReconciliation: sber.cashReconciliation,
          parseSummary: { mode: 'sberbank', ...sber.summary },
        };
      }
    }

    const sheetNames = isLikelySberbankReport(tables, `${file.name} ${bodyText.slice(0, 3000)}`)
      ? ['Весь отчёт Сбербанка', ...tables.map((t) => t.name)]
      : tables.map((t) => t.name);

    let chosen = tables[0];
    if (requestedSheet) {
      const found = tables.find((t) => t.name === requestedSheet);
      if (found) chosen = found;
    } else {
      chosen = [...tables].sort((a, b) => b.score - a.score)[0];
    }

    const headerIdx = findHeaderRowIndex(chosen.matrix);
    const { headers, dataStartIdx } = flattenTableHeaders(chosen.matrix, headerIdx);
    const rows = chosen.matrix.slice(dataStartIdx).filter((r) => r.some((c) => c !== ''));
    const { mapping, confidence } = suggestColumnMapping(headers);
    const detectedBroker = detectBrokerFromContent(headers, file.name, bodyText.slice(0, 1200));

    return {
      fileName: file.name,
      sheetNames,
      selectedSheet: chosen.name,
      headers,
      rows,
      detectedBroker,
      suggestedMapping: mapping,
      confidence,
    };
  }

  // CSV / TSV / TXT
  const text = decodeTextBuffer(buffer);
  const delimiter = detectDelimiter(text);
  const matrix = parseDelimitedText(text, delimiter);

  // Check for Interactive Brokers multi-section CSV
  const ibParsed = tryParseInteractiveBrokers(matrix);
  if (ibParsed) {
    return {
      fileName: file.name,
      sheetNames: ['Activity Statement'],
      selectedSheet: 'Activity Statement',
      headers: ['Дата', 'Тикер', 'Операция', 'Кол-во', 'Цена', 'Сумма', 'Комиссия', 'Валюта'],
      rows: ibParsed.transactions.map((t) => [
        t.date,
        t.ticker,
        t.type,
        String(t.quantity),
        String(t.price),
        String(t.amount),
        String(t.commission),
        t.currency,
      ]),
      detectedBroker: 'Interactive Brokers',
      suggestedMapping: {
        date: 0,
        ticker: 1,
        name: 1,
        type: 2,
        quantity: 3,
        price: 4,
        amount: 5,
        commission: 6,
        tax: null,
        currency: 7,
        assetClass: null,
        marketPrice: null,
      },
      confidence: 'high',
      preExtractedTransactions: ibParsed.transactions,
      preExtractedMarketPrices: ibParsed.marketPrices,
    };
  }

  const headerIdx = findHeaderRowIndex(matrix);
  const { headers, dataStartIdx } = flattenTableHeaders(matrix, headerIdx);
  const rows = matrix.slice(dataStartIdx).filter((r) => r.some((c) => c !== ''));
  const { mapping, confidence } = suggestColumnMapping(headers);
  const detectedBroker = detectBrokerFromContent(headers, file.name, text.slice(0, 600));

  return {
    fileName: file.name,
    sheetNames: ['CSV'],
    selectedSheet: 'CSV',
    headers,
    rows,
    detectedBroker,
    suggestedMapping: mapping,
    confidence,
  };
}

export function buildTransactionsFromMapping(
  sheet: RawParsedSheet,
  mapping: ColumnMapping
): {
  transactions: ParsedTransaction[];
  marketPrices: Record<string, number>;
  cashReconciliation?: Record<string, number>;
} {
  if (sheet.preExtractedTransactions && sheet.preExtractedTransactions.length > 0) {
    return {
      transactions: sheet.preExtractedTransactions,
      marketPrices: sheet.preExtractedMarketPrices ?? {},
      cashReconciliation: sheet.preExtractedCashReconciliation,
    };
  }

  const transactions: ParsedTransaction[] = [];
  const marketPrices: Record<string, number> = {};

  for (const row of sheet.rows) {
    const get = (idx: number | null): string => (idx !== null && idx >= 0 ? (row[idx] ?? '').trim() : '');

    const rawTicker = get(mapping.ticker);
    const rawName = get(mapping.name);
    const rawDate = get(mapping.date);
    const rawType = get(mapping.type);

    // Skip summary/total/section banner rows
    const nonEmptyCells = row.filter((c) => c.trim() !== '');
    if (nonEmptyCells.length <= 1) continue;
    const rowTextLower = nonEmptyCells.join(' ').toLowerCase();
    if (
      !rowTextLower ||
      rowTextLower.startsWith('итого') ||
      rowTextLower.includes('итого по') ||
      rowTextLower.includes('итого,') ||
      rowTextLower.startsWith('всего') ||
      rowTextLower.includes(', всего') ||
      rowTextLower.startsWith('площадка:') ||
      rowTextLower.includes('репо') ||
      rowTextLower.includes('repo') ||
      rowTextLower.startsWith('total')
    ) {
      continue;
    }

    // If a date column is mapped, ensure the row actually contains a date-like value
    if (mapping.date !== null && rawDate && !/\d{2,4}[./-]\d{1,2}[./-]\d{1,4}/.test(rawDate)) {
      continue;
    }

    const futuresExtracted = extractFuturesTicker(`${rawTicker} ${rawName}`);
    const parenTickerMatch = `${rawTicker} ${rawName}`.match(/\(([A-Za-z0-9.-]{2,12})\)/);
    const tickerClean = (
      futuresExtracted ||
      (rawTicker && !/^фьючерс/i.test(rawTicker) ? rawTicker.replace(/\(.*?\)/g, '').trim() : '') ||
      parenTickerMatch?.[1] ||
      rawName.replace(/\(.*?\)/g, '').trim() ||
      'ASSET'
    )
      .toUpperCase()
      .slice(0, 16);

    const qty = Math.abs(parseNumber(get(mapping.quantity)));
    const priceRaw = Math.abs(parseNumber(get(mapping.price)));
    const amountRaw = parseNumber(get(mapping.amount));
    const commission = Math.abs(parseNumber(get(mapping.commission)));
    const tax = Math.abs(parseNumber(get(mapping.tax)));
    const currency = normalizeCurrency(get(mapping.currency));
    const txType = normalizeTxType(rawType, parseNumber(get(mapping.quantity)), amountRaw);
    const assetClass = normalizeAssetClass(get(mapping.assetClass), tickerClean, rawName);

    // Normalize bond % prices ONLY for bonds (when amountRaw / (qty * priceRaw) ~ 10)
    const absAmount = Math.abs(amountRaw);
    let price = priceRaw;
    if (qty > 0 && absAmount > 0) {
      const impliedUnit = absAmount / qty;
      if (
        price <= 0 ||
        (assetClass === 'Облигации' && Math.abs(impliedUnit / Math.max(price, 0.0001) - 10) < 3)
      ) {
        price = impliedUnit;
      }
    }

    const amount = absAmount || qty * price;
    if (amount === 0 && qty === 0) continue;

    const mPrice = parseNumber(get(mapping.marketPrice));
    if (mPrice > 0 && tickerClean) {
      marketPrices[tickerClean] = mPrice;
    }

    transactions.push({
      id: genId('tx'),
      date: parseDateToISO(rawDate),
      ticker: tickerClean,
      name: rawName || tickerClean,
      assetClass,
      type: txType,
      quantity: qty,
      price,
      amount,
      commission,
      tax,
      currency,
      marketPrice: mPrice > 0 ? mPrice : undefined,
    });
  }

  return { transactions, marketPrices };
}
