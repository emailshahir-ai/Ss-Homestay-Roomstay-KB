import React, { useState } from 'react';
import { Download, MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canPromptNative, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (canPromptNative) {
      const result = await promptInstall();
      if (result === 'unavailable') {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        aria-label="Pasang Aplikasi ke Skrin Utama"
        title="Pasang ke Skrin Utama (Add to Home Screen)"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-xs transition-all hover:border-purple-300 hover:bg-purple-50 hover:text-purple-700 active:scale-95 whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4 text-purple-700 shrink-0" aria-hidden="true" />
        <span className="hidden lg:inline">Pasang App</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between bg-purple-700 px-5 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <Smartphone className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h2 id="pwa-install-title" className="font-display text-base font-bold">
                  Simpan ke Skrin Utama Telefon
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Tutup panduan"
                className="rounded-lg p-1 text-purple-100 transition-colors hover:bg-purple-600 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-5 p-5">
              {/* Preview of the Home Screen Icon */}
              <div className="flex items-center gap-4 rounded-xl border border-purple-100 bg-purple-50/70 p-3.5">
                <div className="flex flex-col items-center shrink-0">
                  <img
                    src="/apple-touch-icon.png?v=6"
                    alt="Ikon Aplikasi SS Homestay"
                    className="h-14 w-14 rounded-2xl border border-slate-200 bg-white object-cover shadow-md"
                  />
                  <span className="mt-1 text-[10px] font-semibold text-slate-700">
                    SS Homestay
                  </span>
                </div>
                <div className="text-xs leading-relaxed text-slate-600">
                  <p className="font-semibold text-slate-900">
                    Logo rasmi SS Homestay akan muncul di skrin utama telefon anda.
                  </p>
                  <p className="mt-1">
                    Akses pantas ke kalendar kekosongan, tempahan dan info homestay seperti aplikasi
                    telefon.
                  </p>
                </div>
              </div>

              {/* Step-by-step instructions */}
              {isIOS ? (
                <div className="space-y-2.5 text-sm text-slate-700">
                  <p className="font-semibold text-slate-900">
                    Langkah untuk iPhone / iPad (Safari):
                  </p>
                  <ol className="space-y-2 text-xs leading-relaxed text-slate-600">
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-100 text-[11px] font-bold text-purple-700">
                        1
                      </span>
                      <span>
                        Pastikan pautan dibuka menggunakan pelayar <strong>Safari</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-100 text-[11px] font-bold text-purple-700">
                        2
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        Tekan butang <strong>Kongsi (Share)</strong>{' '}
                        <Share className="inline h-3.5 w-3.5 text-purple-700" /> di bahagian bawah
                        skrin.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-100 text-[11px] font-bold text-purple-700">
                        3
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        Tatal ke bawah dan pilih{' '}
                        <strong>Add to Home Screen</strong>{' '}
                        <PlusSquare className="inline h-3.5 w-3.5 text-purple-700" />, kemudian
                        tekan <strong>Add</strong>.
                      </span>
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-3 text-sm text-slate-700">
                  <div>
                    <p className="font-semibold text-slate-900">
                      Langkah untuk Android (Google Chrome):
                    </p>
                    <ol className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-100 text-[11px] font-bold text-purple-700">
                          1
                        </span>
                        <span className="flex flex-wrap items-center gap-1">
                          Tekan ikon menu 3 titik{' '}
                          <MoreVertical className="inline h-3.5 w-3.5 text-purple-700" /> di
                          penjuru atas kanan Chrome.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-100 text-[11px] font-bold text-purple-700">
                          2
                        </span>
                        <span>
                          Pilih <strong>Add to Home screen</strong> atau{' '}
                          <strong>Pasang aplikasi (Install app)</strong>.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-100 text-[11px] font-bold text-purple-700">
                          3
                        </span>
                        <span>
                          Tekan <strong>Install / Add</strong> dan ikon logo SS Homestay akan terus
                          muncul di skrin utama.
                        </span>
                      </li>
                    </ol>
                  </div>

                  <div className="border-t border-slate-100 pt-3">
                    <p className="font-semibold text-slate-900">
                      Pengguna iPhone / iPad (Safari):
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Buka pautan ini di Safari, tekan butang{' '}
                      <strong>Kongsi (Share)</strong>{' '}
                      <Share className="inline h-3.5 w-3.5 text-purple-700" />, kemudian pilih{' '}
                      <strong>Add to Home Screen</strong>.
                    </p>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full rounded-xl bg-purple-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-purple-800"
              >
                Faham, Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
