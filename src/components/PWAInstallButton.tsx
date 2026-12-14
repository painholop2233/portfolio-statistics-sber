import React, { useState } from 'react';
import { MonitorDown, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'sidebar',
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (variant === 'header' && !isInstallable) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={handleClick}
          className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 whitespace-nowrap shrink-0 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
        >
          <MonitorDown className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Установить на ПК</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
            isInstallable
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <span>{isIOS ? 'Установить на iOS' : 'Установить на ПК'}</span>
          <MonitorDown className="h-3.5 w-3.5" />
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isIOS
                  ? 'Установка FinScope на iPhone / iPad'
                  : 'Установка FinScope на Windows 10 / 11'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-3 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  Нажмите кнопку <strong>Поделиться</strong> на нижней панели Safari.
                </li>
                <li>
                  Прокрутите список и выберите <strong>На экран «Домой»</strong>.
                </li>
              </ol>
            ) : (
              <div className="mt-3 space-y-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {isInIframe && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                    Сейчас приложение открыто внутри встроенного окна предпросмотра — в нём браузер
                    блокирует кнопку установки. Откройте ссылку приложения в отдельной вкладке
                    Chrome или Edge.
                  </p>
                )}
                <ol className="list-decimal space-y-2 pl-4">
                  <li>
                    Откройте FinScope в обычной вкладке <strong>Microsoft Edge</strong> или{' '}
                    <strong>Google Chrome</strong> на Windows 10 / 11.
                  </li>
                  <li>
                    Нажмите на значок <strong>«Установить приложение»</strong> в правой части
                    адресной строки (или откройте меню браузера <strong>⋮ / ⋯</strong> →{' '}
                    <strong>Приложения</strong> → <strong>Установить FinScope</strong>).
                  </li>
                  <li>
                    После подтверждения появится отдельное окно программы, ярлык на рабочем столе и
                    в меню «Пуск», а все загруженные отчёты будут работать без интернета.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-slate-900 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              Понятно
            </button>
          </div>
        </div>
      )}
    </>
  );
};
