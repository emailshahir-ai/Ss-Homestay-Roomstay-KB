import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, CheckCircle2, Clock, Loader2, MessageCircle } from 'lucide-react';
import {
  buildGuestBookingMessage,
  buildWhatsAppUrl,
  formatDisplayPhone,
} from '../utils/whatsapp';
import type { BookingRecord } from './BookingCalendar';
import {
  BookingUnitCode,
  findOverlappingBookings,
  getBookingUnitRaw,
} from '../utils/bookingOverlap';
import { appendPendingBooking } from '../utils/sheetApi';
import { formatRM } from '../utils/sheetParser';

interface WhatsAppBookingFormProps {
  savedOwnerPhone: string;
  prefilledCheckIn?: string | null;
  bookings?: BookingRecord[];
  sheetTab?: string;
  enablePendingQueue?: boolean;
  onBookingSubmitted?: () => Promise<unknown> | void;
}

interface SubmittedPendingSummary {
  nama: string;
  telefon: string;
  unitLabel: string;
  tarikhMasuk: string;
  tarikhKeluar: string;
  nights: number;
  estimatedTotal: number;
  waUrl: string;
}

const UNIT_OPTIONS: { id: string; label: string; rate: number; code: BookingUnitCode }[] = [
  { id: 'Homestay (3 Bilik + Private Pool)', label: 'Homestay (3 Bilik + Private Pool)', rate: 300, code: 'H' },
  { id: 'Roomstay', label: 'Roomstay (Bilik Persinggahan)', rate: 130, code: 'R' },
  { id: 'Homestay & Roomstay', label: 'Homestay & Roomstay (Kombo)', rate: 400, code: 'H+R' },
];

function formatIsoDisplay(iso: string): string {
  if (!iso) return '-';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(y, m - 1, d + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export const WhatsAppBookingForm: React.FC<WhatsAppBookingFormProps> = ({
  savedOwnerPhone,
  prefilledCheckIn,
  bookings = [],
  sheetTab,
  enablePendingQueue = true,
  onBookingSubmitted,
}) => {
  const [nama, setNama] = useState('');
  const [telefon, setTelefon] = useState('');
  const [unit, setUnit] = useState(UNIT_OPTIONS[0].id);
  const [tarikhMasuk, setTarikhMasuk] = useState(() => getTodayIso());
  const [tarikhKeluar, setTarikhKeluar] = useState(() => addDaysIso(getTodayIso(), 1));
  const [bilTetamu, setBilTetamu] = useState('');
  const [catatan, setCatatan] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSummary, setSubmittedSummary] = useState<SubmittedPendingSummary | null>(null);
  const lastSubmittedKeyRef = useRef<string>('');

  useEffect(() => {
    if (prefilledCheckIn) {
      setTarikhMasuk(prefilledCheckIn);
      setTarikhKeluar(addDaysIso(prefilledCheckIn, 1));
      setFormError(null);
    }
  }, [prefilledCheckIn]);

  useEffect(() => {
    lastSubmittedKeyRef.current = '';
  }, [nama, telefon, unit, tarikhMasuk, tarikhKeluar]);

  const nights = useMemo(() => {
    if (!tarikhMasuk || !tarikhKeluar) return 0;
    const [y1, m1, d1] = tarikhMasuk.split('-').map(Number);
    const [y2, m2, d2] = tarikhKeluar.split('-').map(Number);
    if (!y1 || !y2) return 0;
    const diffMs = new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime();
    return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
  }, [tarikhMasuk, tarikhKeluar]);

  const selectedUnitObj = UNIT_OPTIONS.find((u) => u.id === unit) || UNIT_OPTIONS[0];
  const estimatedTotal = nights > 0 ? nights * selectedUnitObj.rate : 0;

  const overlappingBookings = useMemo(() => {
    if (!tarikhMasuk || !tarikhKeluar || nights <= 0) return [];
    return findOverlappingBookings(bookings, tarikhMasuk, tarikhKeluar, selectedUnitObj.code);
  }, [bookings, tarikhMasuk, tarikhKeluar, nights, selectedUnitObj.code]);

  const hasOverlap = overlappingBookings.length > 0;

  const isValid =
    !hasOverlap &&
    nama.trim().length >= 2 &&
    Boolean(tarikhMasuk) &&
    Boolean(tarikhKeluar) &&
    nights > 0;

  const waUrl = useMemo(() => {
    const message = buildGuestBookingMessage({
      nama: nama || 'Tetamu',
      telefon,
      unit,
      tarikhMasuk,
      tarikhKeluar,
      bilTetamu,
      catatan,
      nights,
      estimatedTotal,
    });
    return buildWhatsAppUrl(savedOwnerPhone, message);
  }, [
    nama,
    telefon,
    unit,
    tarikhMasuk,
    tarikhKeluar,
    bilTetamu,
    catatan,
    nights,
    estimatedTotal,
    savedOwnerPhone,
  ]);

  const handleCheckInChange = (val: string) => {
    setTarikhMasuk(val);
    if (val && (!tarikhKeluar || tarikhKeluar <= val)) {
      setTarikhKeluar(addDaysIso(val, 1));
    }
    setFormError(null);
  };

  const validateForm = (): boolean => {
    if (hasOverlap) {
      setFormError(
        'Tarikh yang dipilih telah ditempah dan bertindan. Sila pilih tarikh atau unit lain.'
      );
      return false;
    }
    if (!nama.trim() || nama.trim().length < 2) {
      setFormError('Sila masukkan nama penuh anda terlebih dahulu.');
      return false;
    }
    if (!tarikhMasuk || !tarikhKeluar || nights <= 0) {
      setFormError('Tarikh keluar mestilah selepas tarikh masuk.');
      return false;
    }
    setFormError(null);
    return true;
  };

  const recordPendingBooking = async (resetInputsAfter: boolean): Promise<boolean> => {
    if (!enablePendingQueue) return true;
    const dedupKey = `${nama.trim().toLowerCase()}|${telefon.trim()}|${selectedUnitObj.code}|${tarikhMasuk}|${tarikhKeluar}`;
    if (submitting || lastSubmittedKeyRef.current === dedupKey) {
      return true;
    }

    setSubmitting(true);
    setFormError(null);
    const snapshotSummary: SubmittedPendingSummary = {
      nama: nama.trim(),
      telefon: telefon.trim(),
      unitLabel: selectedUnitObj.label,
      tarikhMasuk,
      tarikhKeluar,
      nights,
      estimatedTotal,
      waUrl,
    };

    try {
      const result = await appendPendingBooking({
        tab: sheetTab || 'Form Responses 1',
        nama: snapshotSummary.nama,
        noTelefon: snapshotSummary.telefon,
        tarikhMasukIso: snapshotSummary.tarikhMasuk,
        tarikhKeluarIso: snapshotSummary.tarikhKeluar,
        pilihanCode: selectedUnitObj.code,
        anggaranJumlah: snapshotSummary.estimatedTotal,
        bilTetamu,
        catatan,
      });

      if (!result.ok) {
        setFormError(
          result.error ||
            'Gagal merekodkan tempahan. Sila cuba semula atau hubungi kami melalui WhatsApp.'
        );
        return false;
      }

      lastSubmittedKeyRef.current = dedupKey;
      setSubmittedSummary(snapshotSummary);
      if (resetInputsAfter) {
        setNama('');
        setTelefon('');
        setBilTetamu('');
        setCatatan('');
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
      await onBookingSubmitted?.();
      return true;
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPendingForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    await recordPendingBooking(true);
  };

  const handleClickWhatsAppLink = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!validateForm()) {
      e.preventDefault();
      return;
    }
    if (enablePendingQueue) {
      void recordPendingBooking(true);
    }
  };

  const displayOwnerPhone = formatDisplayPhone(savedOwnerPhone) || '016-986 7367';

  return (
    <section
      id="borang-whatsapp-tempahan"
      className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Borang Tempahan WhatsApp
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {enablePendingQueue ? (
              <>
                Isi butiran penginapan di bawah dan klik <strong>Hantar ke WhatsApp</strong>. Data
                tempahan akan direkodkan untuk pengesahan Admin terlebih dahulu sebelum disenaraikan
                dalam kalendar, serta terus dihantar ke WhatsApp{' '}
                <span className="font-mono-num font-semibold text-slate-900">
                  {displayOwnerPhone}
                </span>
                .
              </>
            ) : (
              <>
                Isi butiran penginapan di bawah dan hantar tempahan terus ke WhatsApp{' '}
                <span className="font-mono-num font-semibold text-slate-900">
                  {displayOwnerPhone}
                </span>
                .
              </>
            )}
          </p>
        </div>

        {/* Paparan Harga Homestay & Roomstay */}
        <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <button
            type="button"
            onClick={() => setUnit(UNIT_OPTIONS[0].id)}
            className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
              unit === UNIT_OPTIONS[0].id
                ? 'border-emerald-600 bg-emerald-50/80'
                : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Homestay</p>
              <p className="text-[11px] text-slate-500">3 Bilik Air-Cond + Private Pool</p>
            </div>
            <p className="font-mono-num text-sm sm:text-base font-extrabold text-emerald-700 whitespace-nowrap shrink-0">
              RM300<span className="text-xs font-semibold text-slate-600">/Malam</span>
            </p>
          </button>

          <button
            type="button"
            onClick={() => setUnit(UNIT_OPTIONS[1].id)}
            className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
              unit === UNIT_OPTIONS[1].id
                ? 'border-purple-600 bg-purple-50/80'
                : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Roomstay</p>
              <p className="text-[11px] text-slate-500">Bilik Persinggahan Selesa</p>
            </div>
            <p className="font-mono-num text-sm sm:text-base font-extrabold text-purple-700 whitespace-nowrap shrink-0">
              RM130<span className="text-xs font-semibold text-slate-600">/Malam</span>
            </p>
          </button>

          <button
            type="button"
            onClick={() => setUnit(UNIT_OPTIONS[2].id)}
            className={`sm:col-span-2 lg:col-span-1 flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
              unit === UNIT_OPTIONS[2].id
                ? 'border-amber-600 bg-amber-50/80'
                : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Homestay &amp; Roomstay</p>
              <p className="text-[11px] text-slate-500">Pakej Kombo Lengkap</p>
            </div>
            <p className="font-mono-num text-sm sm:text-base font-extrabold text-amber-700 whitespace-nowrap shrink-0">
              RM400<span className="text-xs font-semibold text-slate-600">/Malam</span>
            </p>
          </button>
        </div>
      </div>

      {/* Pending Confirmation Success Banner */}
      {submittedSummary && (
        <div
          role="status"
          className="mt-5 rounded-xl border border-amber-300 bg-amber-50/80 p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800 border border-amber-200">
              <Clock className="h-5 w-5" />
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-slate-900">
                  Permohonan Tempahan Dihantar — Menunggu Pengesahan Admin
                </p>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Tempahan untuk <strong>{submittedSummary.nama}</strong> ({submittedSummary.unitLabel})
                pada{' '}
                <strong className="font-mono-num">
                  {formatIsoDisplay(submittedSummary.tarikhMasuk)} →{' '}
                  {formatIsoDisplay(submittedSummary.tarikhKeluar)}
                </strong>{' '}
                ({submittedSummary.nights} malam · Anggaran{' '}
                <strong className="font-mono-num">
                  {formatRM(submittedSummary.estimatedTotal)}
                </strong>
                ) telah direkodkan. Tarikh ini <strong>belum tersenarai dalam kalendar</strong>{' '}
                sehingga pihak Admin membuat pengesahan.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {submittedSummary.waUrl && (
                  <a
                    href={submittedSummary.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Maklumkan Admin di WhatsApp ({displayOwnerPhone})</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedSummary(null);
                    lastSubmittedKeyRef.current = '';
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-50 transition-colors"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Buat Tempahan Lain</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmitPendingForm}>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label htmlFor="wa-nama" className="block text-xs font-semibold text-slate-700">
            Nama Penuh <span className="text-rose-600">*</span>
          </label>
          <input
            id="wa-nama"
            type="text"
            value={nama}
            onChange={(e) => {
              setNama(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="Contoh: Ahmad bin Ali"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>

        <div>
          <label htmlFor="wa-telefon" className="block text-xs font-semibold text-slate-700">
            No. Telefon Anda
          </label>
          <input
            id="wa-telefon"
            type="tel"
            value={telefon}
            onChange={(e) => setTelefon(e.target.value)}
            placeholder="Contoh: 012-3456789"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>

        <div>
          <label htmlFor="wa-unit" className="block text-xs font-semibold text-slate-700">
            Pilihan Penginapan
          </label>
          <select
            id="wa-unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          >
            {UNIT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label} (RM {opt.rate}/mlm)
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="wa-masuk" className="block text-xs font-semibold text-slate-700">
            Tarikh Masuk <span className="text-rose-600">*</span>
          </label>
          <input
            id="wa-masuk"
            type="date"
            value={tarikhMasuk}
            onChange={(e) => handleCheckInChange(e.target.value)}
            className={`mt-1.5 w-full rounded-lg border px-3 py-2 font-mono-num text-sm text-slate-900 focus:outline-none focus:ring-2 ${
              hasOverlap
                ? 'border-rose-500 bg-rose-50/40 focus:border-rose-600 focus:ring-rose-600/20'
                : 'border-slate-300 focus:border-emerald-600 focus:ring-emerald-600/20'
            }`}
          />
        </div>

        <div>
          <label htmlFor="wa-keluar" className="block text-xs font-semibold text-slate-700">
            Tarikh Keluar <span className="text-rose-600">*</span>
          </label>
          <input
            id="wa-keluar"
            type="date"
            value={tarikhKeluar}
            min={tarikhMasuk ? addDaysIso(tarikhMasuk, 1) : undefined}
            onChange={(e) => {
              setTarikhKeluar(e.target.value);
              if (formError) setFormError(null);
            }}
            className={`mt-1.5 w-full rounded-lg border px-3 py-2 font-mono-num text-sm text-slate-900 focus:outline-none focus:ring-2 ${
              hasOverlap
                ? 'border-rose-500 bg-rose-50/40 focus:border-rose-600 focus:ring-rose-600/20'
                : 'border-slate-300 focus:border-emerald-600 focus:ring-emerald-600/20'
            }`}
          />
        </div>

        <div>
          <label htmlFor="wa-tetamu" className="block text-xs font-semibold text-slate-700">
            Bilangan Tetamu (Pilihan)
          </label>
          <input
            id="wa-tetamu"
            type="number"
            min="1"
            max="30"
            value={bilTetamu}
            onChange={(e) => setBilTetamu(e.target.value)}
            placeholder="Contoh: 6"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>

        <div className="sm:col-span-2 lg:col-span-3">
          <label htmlFor="wa-catatan" className="block text-xs font-semibold text-slate-700">
            Catatan Tambahan (Pilihan)
          </label>
          <input
            id="wa-catatan"
            type="text"
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Contoh: Permintaan extra toto, jangkaan masa ketibaan, dll."
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>
      </div>

      {hasOverlap && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-900"
        >
          <Ban className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-rose-800">Tarikh Telah Ditempah</p>
            <p className="text-rose-800">
              Tarikh yang dipilih bertindan dengan rekod tempahan sedia ada:{' '}
              <span className="font-semibold">
                {overlappingBookings
                  .map((b) => {
                    const unitText = getBookingUnitRaw(b) || 'Penginapan';
                    return `${unitText} (${formatIsoDisplay(b.masuk)}–${formatIsoDisplay(
                      b.keluar
                    )})`;
                  })
                  .join(', ')}
              </span>
              .
            </p>
            <p className="font-semibold text-rose-700">
              Tempahan tidak boleh diteruskan bagi tarikh ini. Sila pilih tarikh atau pilihan penginapan lain.
            </p>
          </div>
        </div>
      )}

      {formError && !hasOverlap && (
        <p className="mt-3 text-sm font-medium text-rose-600" role="alert">
          {formError}
        </p>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-slate-100 pt-4">
        <p className="text-xs text-slate-500">
          Waktu Masuk: 3:00 Petang · Waktu Keluar: 12:00 Tengah hari · Kadar musim perayaan mungkin berbeza.
        </p>
        {hasOverlap ? (
          <button
            type="button"
            disabled
            className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-rose-300 bg-rose-100 px-5 py-2.5 text-sm font-semibold text-rose-700 whitespace-nowrap shrink-0"
          >
            <Ban className="h-4 w-4" />
            <span>Tarikh Telah Ditempah</span>
          </button>
        ) : (
          <a
            href={isValid && waUrl ? waUrl : '#borang-whatsapp-tempahan'}
            target={isValid && waUrl ? '_blank' : undefined}
            rel={isValid && waUrl ? 'noopener noreferrer' : undefined}
            onClick={handleClickWhatsAppLink}
            aria-disabled={submitting}
            className={`inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0 ${
              submitting ? 'opacity-70 pointer-events-none' : ''
            }`}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Menyimpan &amp; Membuka WhatsApp...</span>
              </>
            ) : (
              <>
                <MessageCircle className="h-4 w-4" />
                <span>Hantar ke WhatsApp</span>
              </>
            )}
          </a>
        )}
      </div>
      </form>
    </section>
  );
};
