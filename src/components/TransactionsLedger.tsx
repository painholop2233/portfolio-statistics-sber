import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2, Download } from 'lucide-react';
import type {
  AssetClass,
  CurrencyCode,
  ParsedTransaction,
  TransactionType,
} from '../types/portfolio';
import { formatDateRu, formatMoney, formatQty } from '../utils/formatters';
import { extractFuturesTicker } from '../utils/sberParser';

interface TransactionsLedgerProps {
  transactions: ParsedTransaction[];
  onAddTransaction: (tx: ParsedTransaction) => void;
  onDeleteTransaction: (id: string) => void;
  onUpdateTransactionTicker?: (id: string, newTicker: string) => void;
}

const TX_TYPE_LABELS: Record<TransactionType, string> = {
  buy: 'Покупка',
  sell: 'Продажа',
  dividend: 'Дивиденд',
  coupon: 'Купон',
  commission: 'Комиссия',
  tax: 'Налог',
  deposit: 'Пополнение',
  withdrawal: 'Вывод',
  variation_margin: 'Вар. маржа',
};

export const TransactionsLedger: React.FC<TransactionsLedgerProps> = ({
  transactions,
  onAddTransaction,
  onDeleteTransaction,
  onUpdateTransactionTicker,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [showForm, setShowForm] = useState(false);
  const [editingTickerId, setEditingTickerId] = useState<string | null>(null);
  const [tickerDraft, setTickerDraft] = useState('');

  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newTicker, setNewTicker] = useState('');
  const [newName, setNewName] = useState('');
  const [newClass, setNewClass] = useState<AssetClass>('Акции');
  const [newType, setNewType] = useState<TransactionType>('buy');
  const [newQty, setNewQty] = useState('10');
  const [newPrice, setNewPrice] = useState('100');
  const [newAmount, setNewAmount] = useState('1000');
  const [newComm, setNewComm] = useState('0');
  const [newCurr, setNewCurr] = useState<CurrencyCode>('RUB');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...transactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((t) => (typeFilter === 'ALL' ? true : t.type === typeFilter))
      .filter((t) =>
        q ? t.ticker.toLowerCase().includes(q) || t.name.toLowerCase().includes(q) : true
      );
  }, [transactions, search, typeFilter]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ticker = newTicker.trim().toUpperCase();
    if (!ticker) return;
    const qty = Math.abs(parseFloat(newQty.replace(',', '.')) || 0);
    const price = Math.abs(parseFloat(newPrice.replace(',', '.')) || 0);
    const amountRaw = Math.abs(parseFloat(newAmount.replace(',', '.')) || 0);
    const comm = Math.abs(parseFloat(newComm.replace(',', '.')) || 0);

    const isCashFlow =
      newType === 'dividend' ||
      newType === 'coupon' ||
      newType === 'tax' ||
      newType === 'commission' ||
      newType === 'variation_margin';
    const amount = isCashFlow ? amountRaw : amountRaw || qty * price;

    onAddTransaction({
      id: `manual_${Date.now().toString(36)}`,
      date: newDate,
      ticker,
      name: newName.trim() || ticker,
      assetClass: newClass,
      type: newType,
      quantity: isCashFlow ? 0 : qty,
      price: isCashFlow ? 0 : price,
      amount,
      commission: comm,
      tax: 0,
      currency: newCurr,
    });

    setNewTicker('');
    setNewName('');
    setShowForm(false);
  };

  const handleExportCsv = () => {
    const header = 'Дата;Тикер;Наименование;Категория;Операция;Количество;Цена;Сумма;Комиссия;Налог;Валюта';
    const lines = filtered.map((t) =>
      [
        t.date,
        t.ticker,
        t.name,
        t.assetClass,
        TX_TYPE_LABELS[t.type],
        t.quantity,
        t.price,
        t.amount,
        t.commission,
        t.tax,
        t.currency,
      ].join(';')
    );
    const blob = new Blob(['\uFEFF' + [header, ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'portfolio_transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Журнал операций
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Все импортированные сделки, дивиденды, купоны и списания ({filtered.length} из {transactions.length})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по тикеру..."
                className="w-40 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Все типы</option>
              <option value="buy">Покупки</option>
              <option value="sell">Продажи</option>
              <option value="variation_margin">Вар. маржа</option>
              <option value="dividend">Дивиденды</option>
              <option value="coupon">Купоны</option>
              <option value="commission">Комиссии</option>
              <option value="tax">Налоги</option>
              <option value="deposit">Пополнения</option>
              <option value="withdrawal">Выводы</option>
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Экспорт CSV
            </button>

            <button
              type="button"
              onClick={() => setShowForm(!showForm)}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить сделку
            </button>
          </div>
        </div>

        {/* Manual Transaction Form */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="mb-5 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Дата</label>
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Тикер *</label>
              <input
                type="text"
                required
                placeholder="SBER"
                value={newTicker}
                onChange={(e) => setNewTicker(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Название</label>
              <input
                type="text"
                placeholder="Сбербанк"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Операция</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as TransactionType)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="buy">Покупка</option>
                <option value="sell">Продажа</option>
                <option value="dividend">Дивиденд</option>
                <option value="coupon">Купон</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Категория</label>
              <select
                value={newClass}
                onChange={(e) => setNewClass(e.target.value as AssetClass)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="Акции">Акции</option>
                <option value="ETF / Фонды">ETF / Фонды</option>
                <option value="Облигации">Облигации</option>
                <option value="Фьючерсы">Фьючерсы</option>
                <option value="Валюта">Валюта</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Количество</label>
              <input
                type="text"
                value={newQty}
                onChange={(e) => {
                  setNewQty(e.target.value);
                  const q = parseFloat(e.target.value.replace(',', '.')) || 0;
                  const p = parseFloat(newPrice.replace(',', '.')) || 0;
                  if (q > 0 && p > 0) setNewAmount(String((q * p).toFixed(2)));
                }}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Цена</label>
              <input
                type="text"
                value={newPrice}
                onChange={(e) => {
                  setNewPrice(e.target.value);
                  const q = parseFloat(newQty.replace(',', '.')) || 0;
                  const p = parseFloat(e.target.value.replace(',', '.')) || 0;
                  if (q > 0 && p > 0) setNewAmount(String((q * p).toFixed(2)));
                }}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Сумма</label>
              <input
                type="text"
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Комиссия / Валюта</label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  value={newComm}
                  onChange={(e) => setNewComm(e.target.value)}
                  className="w-1/2 rounded border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
                <select
                  value={newCurr}
                  onChange={(e) => setNewCurr(e.target.value as CurrencyCode)}
                  className="w-1/2 rounded border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="RUB">RUB</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="CNY">CNY</option>
                </select>
              </div>
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="w-full rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                Сохранить
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-y border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Дата</th>
                <th className="py-2.5 px-3 font-medium">Инструмент</th>
                <th className="py-2.5 px-3 font-medium">Тип</th>
                <th className="py-2.5 px-3 text-right font-medium">Кол-во</th>
                <th className="py-2.5 px-3 text-right font-medium">Цена</th>
                <th className="py-2.5 px-3 text-right font-medium">Сумма</th>
                <th className="py-2.5 px-3 text-right font-medium">Комиссия / Налог</th>
                <th className="py-2.5 pl-3 text-right font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((tx) => {
                const displayTicker =
                  tx.ticker && tx.ticker !== 'ASSET' && tx.ticker !== 'OTHER'
                    ? tx.ticker
                    : extractFuturesTicker(tx.name) || tx.ticker || '—';

                return (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3 font-mono-num text-slate-600 dark:text-slate-400">
                      {formatDateRu(tx.date)}
                    </td>
                    <td className="py-2.5 px-3">
                      {editingTickerId === tx.id && onUpdateTransactionTicker ? (
                        <input
                          type="text"
                          autoFocus
                          value={tickerDraft}
                          onChange={(e) => setTickerDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const cleaned = tickerDraft.trim().toUpperCase();
                              if (cleaned) onUpdateTransactionTicker(tx.id, cleaned);
                              setEditingTickerId(null);
                            } else if (e.key === 'Escape') {
                              setEditingTickerId(null);
                            }
                          }}
                          onBlur={() => {
                            const cleaned = tickerDraft.trim().toUpperCase();
                            if (cleaned) onUpdateTransactionTicker(tx.id, cleaned);
                            setEditingTickerId(null);
                          }}
                          className="w-28 rounded border border-blue-500 bg-white px-1.5 py-0.5 font-mono-num text-xs font-semibold uppercase text-slate-900 outline-none dark:bg-slate-800 dark:text-slate-100"
                        />
                      ) : (
                        <span
                          onClick={() => {
                            if (!onUpdateTransactionTicker) return;
                            setEditingTickerId(tx.id);
                            setTickerDraft(displayTicker === '—' ? '' : displayTicker);
                          }}
                          title={onUpdateTransactionTicker ? 'Нажмите, чтобы изменить тикер' : undefined}
                          className={`font-mono-num font-semibold text-slate-900 dark:text-slate-100 ${
                            onUpdateTransactionTicker ? 'cursor-pointer hover:text-blue-600 dark:hover:text-blue-400' : ''
                          }`}
                        >
                          {displayTicker}
                        </span>
                      )}
                      {tx.name && tx.name !== displayTicker && (
                        <span className="ml-2 text-slate-500 dark:text-slate-400">{tx.name}</span>
                      )}
                    </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`font-medium ${
                        tx.type === 'buy'
                          ? 'text-slate-800 dark:text-slate-200'
                          : tx.type === 'sell'
                          ? 'text-amber-700 dark:text-amber-400'
                          : tx.type === 'dividend' || tx.type === 'coupon'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : tx.type === 'variation_margin'
                          ? tx.amount >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {TX_TYPE_LABELS[tx.type]}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300">
                    {tx.quantity > 0 ? formatQty(tx.quantity) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 dark:text-slate-400">
                    {tx.price > 0 ? formatMoney(tx.price, tx.currency) : '—'}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-num font-medium ${
                      tx.type === 'variation_margin'
                        ? tx.amount >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formatMoney(tx.amount, tx.currency, {
                      signed: tx.type === 'variation_margin',
                    })}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-500 dark:text-slate-400">
                    {tx.commission + tx.tax > 0
                      ? formatMoney(tx.commission + tx.tax, tx.currency)
                      : '—'}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteTransaction(tx.id)}
                      title="Удалить операцию"
                      className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
