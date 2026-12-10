import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  FileText,
  MessageCircle,
  Pencil,
  Phone,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  SheetMeta,
  SheetRowRecord,
  formatRM,
  stripPendingBookingMarker,
} from '../utils/sheetParser';
import type { BookingRecord } from './BookingCalendar';
import {
  BookingUnitCode,
  findOverlappingBookings,
} from '../utils/bookingOverlap';
import {
  buildAdminConfirmationMessage,
  buildWhatsAppUrl,
  formatDisplayPhone,
  normalizeMalaysiaPhone,
} from '../utils/whatsapp';

interface AdminBookingListProps {
  bookings?: BookingRecord[];
  sheetRows: SheetRowRecord[];
  sheetMeta: SheetMeta | null;
  loading: boolean;
  error: string | null;
  onConfirmRow?: (row: SheetRowRecord) => void;
  onEditRow: (row: SheetRowRecord) => void;
  onDeleteRow: (row: SheetRowRecord) => void;
  onCreateReceipt?: (row: SheetRowRecord) => void;
  onCreateQuotation?: (row: SheetRowRecord) => void;
  onGoToCreateBooking?: () => void;
  onRefresh: () => Promise<unknown> | void;
}

type BookingFilter = 'semua' | 'menunggu' | 'disahkan' | 'H' | 'R' | 'H+R';
type SortMode = 'tarikh_desc' | 'baris_desc' | 'tarikh_asc';

function calculateNights(masukIso: string, keluarIso: string): number {
  if (!masukIso || !keluarIso) return 0;
  const [y1, m1, d1] = masukIso.split('-').map(Number);
  const [y2, m2, d2] = keluarIso.split('-').map(Number);
  if (!y1 || !y2) return 0;
  const diffMs = new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime();
  return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

function getUnitBadgeClasses(code: string): string {
  if (code === 'H') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (code === 'R') return 'bg-sky-50 text-sky-800 border-sky-200';
  if (code === 'H+R') return 'bg-purple-50 text-purple-800 border-purple-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export const AdminBookingList: React.FC<AdminBookingListProps> = ({
  bookings = [],
  sheetRows,
  sheetMeta,
  loading,
  error,
  onConfirmRow,
  onEditRow,
  onDeleteRow,
  onCreateReceipt,
  onCreateQuotation,
  onGoToCreateBooking,
  onRefresh,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<BookingFilter>('semua');
  const [sortMode, setSortMode] = useState<SortMode>('tarikh_desc');

  // Pending bookings waiting for Admin confirmation (NOT listed in calendar yet)
  const pendingBookingRows = useMemo(() => {
    return sheetRows
      .filter((row) => row.statusPengesahan === 'menunggu')
      .sort((a, b) => b.rowNumber - a.rowNumber);
  }, [sheetRows]);

  // All guest bookings (both pending and confirmed)
  const allBookingRows = useMemo(() => {
    return sheetRows.filter(
      (row) =>
        row.statusPengesahan === 'menunggu' ||
        row.kategori === 'tempahan' ||
        Boolean(row.nama && (row.tarikhMasukRaw || row.pilihanCode))
    );
  }, [sheetRows]);

  // Confirmed guest bookings (already listed in calendar)
  const confirmedBookingRows = useMemo(() => {
    return allBookingRows.filter((row) => row.statusPengesahan !== 'menunggu');
  }, [allBookingRows]);

  const filterCounts = useMemo(() => {
    let h = 0;
    let r = 0;
    let hr = 0;
    allBookingRows.forEach((row) => {
      if (row.pilihanCode === 'H') h += 1;
      else if (row.pilihanCode === 'R') r += 1;
      else if (row.pilihanCode === 'H+R') hr += 1;
    });
    return {
      total: allBookingRows.length,
      pending: pendingBookingRows.length,
      confirmed: confirmedBookingRows.length,
      h,
      r,
      hr,
    };
  }, [allBookingRows, pendingBookingRows.length, confirmedBookingRows.length]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allBookingRows.filter((row) => {
      if (activeFilter === 'menunggu' && row.statusPengesahan !== 'menunggu') return false;
      if (activeFilter === 'disahkan' && row.statusPengesahan === 'menunggu') return false;
      if (
        (activeFilter === 'H' || activeFilter === 'R' || activeFilter === 'H+R') &&
        row.pilihanCode !== activeFilter
      ) {
        return false;
      }
      if (q) {
        const hay =
          `#${row.rowNumber} ${row.nama} ${row.noTelefon} ${row.pilihanLabel} ${row.pilihanCode} ${row.tarikhMasukDisplay} ${row.tarikhKeluarDisplay} ${row.perkara} ${row.statusPengesahan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      // Keep pending bookings pinned at the top so Admin always spots them immediately
      if (a.statusPengesahan !== b.statusPengesahan) {
        return a.statusPengesahan === 'menunggu' ? -1 : 1;
      }
      if (sortMode === 'baris_desc') {
        return b.rowNumber - a.rowNumber;
      }
      if (sortMode === 'tarikh_asc') {
        const dateCmp = (a.tarikhMasukIso || '9999-99-99').localeCompare(
          b.tarikhMasukIso || '9999-99-99'
        );
        return dateCmp !== 0 ? dateCmp : a.rowNumber - b.rowNumber;
      }
      // tarikh_desc
      const dateCmp = (b.tarikhMasukIso || '').localeCompare(a.tarikhMasukIso || '');
      return dateCmp !== 0 ? dateCmp : b.rowNumber - a.rowNumber;
    });
  }, [allBookingRows, searchQuery, activeFilter, sortMode]);

  const totalDisplayedAmount = useMemo(
    () => filteredBookings.reduce((sum, row) => sum + (row.jumlah || 0), 0),
    [filteredBookings]
  );

  return (
    <div className="space-y-4">
      {/* Header Summary Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-white">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold tracking-tight text-slate-900">
                Senarai Tetamu Membuat Tempahan
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                <span className="font-mono-num font-semibold text-slate-700">
                  {confirmedBookingRows.length} disahkan dalam kalendar
                </span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span
                  className={`font-mono-num font-semibold ${
                    pendingBookingRows.length > 0 ? 'text-amber-700' : 'text-slate-600'
                  }`}
                >
                  {pendingBookingRows.length} menunggu pengesahan
                </span>
                {sheetMeta?.lastSyncedAt && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono-num">Disegerak {sheetMeta.lastSyncedAt}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGoToCreateBooking && (
              <button
                type="button"
                onClick={onGoToCreateBooking}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                <span>Tambah Tempahan</span>
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Memuat...' : 'Segar Semula'}</span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* Pending Bookings Awaiting Admin Confirmation (Always visible so Admin can always find & confirm bookings) */}
      <section
        className={`rounded-xl overflow-hidden ${
          pendingBookingRows.length > 0
            ? 'border-2 border-amber-300 bg-amber-50/70'
            : 'border border-amber-200 bg-amber-50/40'
        }`}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-amber-200/80 bg-amber-100/60 px-4 sm:px-5 py-3.5">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-600 text-white">
              <Clock className="h-4.5 w-4.5" />
            </div>
            <div>
              <h4 className="text-sm sm:text-base font-bold text-slate-900">
                Menunggu Pengesahan Admin ({pendingBookingRows.length})
              </h4>
              <p className="text-xs text-amber-950/80">
                Tempahan di sini <strong>belum tersenarai dalam kalendar</strong>. Semak butiran dan
                klik <strong>Sahkan &amp; Masuk Kalendar</strong> untuk menyenaraikannya ke dalam
                Kalendar Kekosongan.
              </p>
            </div>
          </div>
          {onGoToCreateBooking && pendingBookingRows.length === 0 && (
            <button
              type="button"
              onClick={onGoToCreateBooking}
              className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 transition-colors whitespace-nowrap shrink-0"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              <span>Rekod Tempahan Baharu</span>
            </button>
          )}
        </div>

        {pendingBookingRows.length === 0 ? (
          <div className="bg-white/90 px-5 py-4 text-xs text-slate-600">
            Tiada tempahan baharu yang menunggu pengesahan buat masa ini. Sebarang tempahan yang
            dibuat melalui <strong>Borang Tempahan Utama</strong> atau butang{' '}
            <strong>Tambah Tempahan</strong> (status <em>Menunggu Pengesahan</em>) akan dipaparkan
            di ruangan ini terlebih dahulu bersama butang{' '}
            <strong className="text-emerald-700">Sahkan &amp; Masuk Kalendar</strong>.
          </div>
        ) : (
          <div className="divide-y divide-amber-200/80 bg-white">
            {pendingBookingRows.map((row) => {
              const validPhone = normalizeMalaysiaPhone(row.noTelefon);
              const nights = calculateNights(row.tarikhMasukIso, row.tarikhKeluarIso);
              const cleanNote = stripPendingBookingMarker(row.perkara);
              const isUnitCode =
                row.pilihanCode === 'H' ||
                row.pilihanCode === 'R' ||
                row.pilihanCode === 'H+R';
              const overlaps =
                isUnitCode && row.tarikhMasukIso && row.tarikhKeluarIso && nights > 0
                  ? findOverlappingBookings(
                      bookings,
                      row.tarikhMasukIso,
                      row.tarikhKeluarIso,
                      row.pilihanCode as BookingUnitCode
                    )
                  : [];

              const waHref = validPhone
                ? buildWhatsAppUrl(
                    validPhone,
                    buildAdminConfirmationMessage({
                      nama: row.nama,
                      unit: row.pilihanLabel || 'Penginapan',
                      tarikhMasuk: row.tarikhMasukIso || row.tarikhMasukDisplay,
                      tarikhKeluar: row.tarikhKeluarIso || row.tarikhKeluarDisplay,
                      jumlah: row.jumlah,
                    })
                  )
                : '';

              return (
                <div
                  key={row.id}
                  className="p-4 sm:px-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between hover:bg-amber-50/40 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                        <Clock className="h-3 w-3" />
                        <span>Belum dalam Kalendar</span>
                      </span>
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getUnitBadgeClasses(
                          row.pilihanCode
                        )}`}
                      >
                        {row.pilihanLabel || 'Penginapan'}
                      </span>
                      <span className="font-mono-num text-[11px] text-slate-400">
                        #{row.rowNumber}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <p className="text-sm font-bold text-slate-900">{row.nama}</p>
                      {row.noTelefon && (
                        <span className="inline-flex items-center gap-1 font-mono-num text-xs text-slate-600">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {validPhone ? formatDisplayPhone(row.noTelefon) : row.noTelefon}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
                      <span className="inline-flex items-center gap-1.5 font-mono-num font-semibold">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                        {row.tarikhMasukDisplay || '—'}
                        {row.tarikhKeluarDisplay ? ` → ${row.tarikhKeluarDisplay}` : ''}
                        {nights > 0 ? ` (${nights} mlm)` : ''}
                      </span>
                      {row.jumlah > 0 && (
                        <span className="font-mono-num font-bold text-emerald-700">
                          Anggaran: {formatRM(row.jumlah)}
                        </span>
                      )}
                      {row.timestamp && (
                        <span className="font-mono-num text-[11px] text-slate-400">
                          Dihantar: {row.timestamp}
                        </span>
                      )}
                    </div>

                    {cleanNote && <p className="text-xs text-slate-500">{cleanNote}</p>}

                    {overlaps.length > 0 && (
                      <p className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Bertindan dengan tempahan disahkan ({overlaps.map((o) => o.nama).join(', ')})
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onConfirmRow && (
                      <button
                        type="button"
                        onClick={() => onConfirmRow(row)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Sahkan &amp; Masuk Kalendar</span>
                      </button>
                    )}
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                        title={`WhatsApp ${row.nama}`}
                        aria-label={`WhatsApp ${row.nama}`}
                      >
                        <MessageCircle className="h-4 w-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditRow(row)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
                      title={`Edit tempahan ${row.nama}`}
                      aria-label={`Edit tempahan ${row.nama}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRow(row)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors"
                      title={`Tolak / Padam tempahan ${row.nama}`}
                      aria-label={`Tolak / Padam tempahan ${row.nama}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Search, Filter & Bookings List */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          {/* Status & Unit Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'semua', label: `Semua (${filterCounts.total})` },
                { id: 'menunggu', label: `Menunggu (${filterCounts.pending})` },
                { id: 'disahkan', label: `Disahkan (${filterCounts.confirmed})` },
                { id: 'H', label: `Homestay (${filterCounts.h})` },
                { id: 'R', label: `Roomstay (${filterCounts.r})` },
                { id: 'H+R', label: `Kombo (${filterCounts.hr})` },
              ] as { id: BookingFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeFilter === tab.id
                    ? tab.id === 'menunggu'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-white text-slate-900 shadow-xs'
                    : tab.id === 'menunggu' && filterCounts.pending > 0
                    ? 'text-amber-800 hover:text-amber-950'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search & Sort Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, telefon, tarikh..."
                className="w-full sm:w-56 rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <select
              aria-label="Susunan senarai tempahan"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-600 focus:outline-none"
            >
              <option value="tarikh_desc">Tarikh Masuk Terkini</option>
              <option value="baris_desc">Rekod Terbaharu Masuk</option>
              <option value="tarikh_asc">Tarikh Masuk Terawal</option>
            </select>
          </div>
        </div>

        {/* Loading / Empty / Data Views */}
        {loading && allBookingRows.length === 0 ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-14 w-full animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-800">Tiada rekod tempahan ditemui</p>
            <p className="mt-1 text-xs text-slate-500">
              Cuba laraskan carian atau penapis di atas, atau klik Tambah Tempahan untuk merekod tetamu baharu.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 pl-5 pr-2 whitespace-nowrap">Bil</th>
                    <th className="py-3 px-3">Nama Tetamu &amp; Telefon</th>
                    <th className="py-3 px-3 whitespace-nowrap">Unit &amp; Status</th>
                    <th className="py-3 px-3 whitespace-nowrap">Tarikh Menginap</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Jumlah (RM)</th>
                    <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredBookings.map((row, index) => {
                    const isPending = row.statusPengesahan === 'menunggu';
                    const cleanPerkara = stripPendingBookingMarker(row.perkara);
                    const validPhone = normalizeMalaysiaPhone(row.noTelefon);
                    const nights = calculateNights(row.tarikhMasukIso, row.tarikhKeluarIso);
                    const waHref = validPhone
                      ? buildWhatsAppUrl(
                          validPhone,
                          buildAdminConfirmationMessage({
                            nama: row.nama,
                            unit: row.pilihanLabel || 'Penginapan',
                            tarikhMasuk: row.tarikhMasukIso || row.tarikhMasukDisplay,
                            tarikhKeluar: row.tarikhKeluarIso || row.tarikhKeluarDisplay,
                            jumlah: row.jumlah,
                          })
                        )
                      : '';

                    return (
                      <tr
                        key={row.id}
                        className={`transition-colors ${
                          isPending
                            ? 'bg-amber-50/50 hover:bg-amber-50/90'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-2 align-top whitespace-nowrap">
                          <span className="font-mono-num text-xs font-semibold text-slate-500">
                            {index + 1}
                          </span>
                          <span className="ml-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-500">
                            #{row.rowNumber}
                          </span>
                        </td>

                        <td className="py-3.5 px-3 align-top min-w-[200px]">
                          <p className="font-semibold text-slate-900 leading-snug">{row.nama}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500">
                            {row.noTelefon ? (
                              <span className="inline-flex items-center gap-1 font-mono-num">
                                <Phone className="h-3 w-3 text-slate-400" />
                                {validPhone ? formatDisplayPhone(row.noTelefon) : row.noTelefon}
                              </span>
                            ) : (
                              <span className="text-slate-400">Tiada no. telefon</span>
                            )}
                          </div>
                          {cleanPerkara && (
                            <p className="mt-1 text-[11px] text-slate-500 line-clamp-1">
                              {cleanPerkara}
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${getUnitBadgeClasses(
                                row.pilihanCode
                              )}`}
                            >
                              {row.pilihanLabel || 'Penginapan'}
                            </span>
                            {isPending ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                <Clock className="h-3 w-3" />
                                <span>Belum dalam Kalendar</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Disahkan (Kalendar)</span>
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <p className="font-mono-num text-xs font-medium text-slate-800">
                            {row.tarikhMasukDisplay || '—'}
                            {row.tarikhKeluarDisplay ? ` → ${row.tarikhKeluarDisplay}` : ''}
                          </p>
                          {nights > 0 && (
                            <p className="mt-0.5 text-[11px] text-slate-500">{nights} malam</p>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top text-right font-mono-num text-xs font-bold text-emerald-700 whitespace-nowrap">
                          {row.jumlah > 0 ? formatRM(row.jumlah) : '—'}
                        </td>

                        <td className="py-3.5 pl-3 pr-5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isPending && onConfirmRow && (
                              <button
                                type="button"
                                onClick={() => onConfirmRow(row)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
                                title={`Sahkan tempahan ${row.nama} & masuk ke kalendar`}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Sahkan</span>
                              </button>
                            )}
                            {waHref && (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                                title={`Hantar WhatsApp kepada ${row.nama}`}
                                aria-label={`Hantar WhatsApp kepada ${row.nama}`}
                              >
                                <MessageCircle className="h-4 w-4" />
                              </a>
                            )}
                            {onCreateReceipt && (
                              <button
                                type="button"
                                onClick={() => onCreateReceipt(row)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 transition-colors"
                                title={`Cetak Resit PDF untuk ${row.nama}`}
                                aria-label={`Cetak Resit PDF untuk ${row.nama}`}
                              >
                                <Receipt className="h-4 w-4" />
                              </button>
                            )}
                            {onCreateQuotation && (
                              <button
                                type="button"
                                onClick={() => onCreateQuotation(row)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 transition-colors"
                                title={`Jana Sebut Harga PDF untuk ${row.nama}`}
                                aria-label={`Jana Sebut Harga PDF untuk ${row.nama}`}
                              >
                                <FileText className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditRow(row)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
                              title={`Edit tempahan ${row.nama}`}
                              aria-label={`Edit tempahan ${row.nama}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRow(row)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors"
                              title={`Padam tempahan ${row.nama}`}
                              aria-label={`Padam tempahan ${row.nama}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (No horizontal overflow, prominent Confirm, Edit & Delete icons) */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredBookings.map((row, index) => {
                const isPending = row.statusPengesahan === 'menunggu';
                const cleanPerkara = stripPendingBookingMarker(row.perkara);
                const validPhone = normalizeMalaysiaPhone(row.noTelefon);
                const nights = calculateNights(row.tarikhMasukIso, row.tarikhKeluarIso);
                const waHref = validPhone
                  ? buildWhatsAppUrl(
                      validPhone,
                      buildAdminConfirmationMessage({
                        nama: row.nama,
                        unit: row.pilihanLabel || 'Penginapan',
                        tarikhMasuk: row.tarikhMasukIso || row.tarikhMasukDisplay,
                        tarikhKeluar: row.tarikhKeluarIso || row.tarikhKeluarDisplay,
                        jumlah: row.jumlah,
                      })
                    )
                  : '';

                return (
                  <div
                    key={row.id}
                    className={`p-4 space-y-3 ${isPending ? 'bg-amber-50/50' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-num text-[11px] font-bold text-slate-400">
                            {index + 1}.
                          </span>
                          <p className="font-bold text-slate-900 truncate">{row.nama}</p>
                        </div>
                        <p className="mt-0.5 flex items-center gap-1 font-mono-num text-xs text-slate-500">
                          <Phone className="h-3 w-3 shrink-0 text-slate-400" />
                          <span>
                            {row.noTelefon
                              ? validPhone
                                ? formatDisplayPhone(row.noTelefon)
                                : row.noTelefon
                              : 'Tiada no. telefon'}
                          </span>
                        </p>
                        <div className="mt-1.5">
                          {isPending ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                              <Clock className="h-3 w-3" />
                              <span>Belum dalam Kalendar</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Disahkan (Kalendar)</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getUnitBadgeClasses(
                            row.pilihanCode
                          )}`}
                        >
                          {row.pilihanLabel || 'Penginapan'}
                        </span>
                        <p className="mt-1 font-mono-num text-xs font-bold text-emerald-700">
                          {row.jumlah > 0 ? formatRM(row.jumlah) : '—'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-mono-num font-medium text-slate-700">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                        {row.tarikhMasukDisplay || '—'}
                        {row.tarikhKeluarDisplay ? ` → ${row.tarikhKeluarDisplay}` : ''}
                      </span>
                      {nights > 0 && (
                        <span className="font-medium text-slate-500">{nights} malam</span>
                      )}
                    </div>

                    {cleanPerkara && (
                      <p className="text-xs text-slate-500">{cleanPerkara}</p>
                    )}

                    {isPending && onConfirmRow && (
                      <button
                        type="button"
                        onClick={() => onConfirmRow(row)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Sahkan &amp; Masuk Kalendar</span>
                      </button>
                    )}

                    {/* Action Icons Row */}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        {waHref && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                            title={`WhatsApp ${row.nama}`}
                            aria-label={`WhatsApp ${row.nama}`}
                          >
                            <MessageCircle className="h-4 w-4" />
                          </a>
                        )}
                        {onCreateReceipt && (
                          <button
                            type="button"
                            onClick={() => onCreateReceipt(row)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 transition-colors"
                            title={`Resit PDF ${row.nama}`}
                            aria-label={`Resit PDF ${row.nama}`}
                          >
                            <Receipt className="h-4 w-4" />
                          </button>
                        )}
                        {onCreateQuotation && (
                          <button
                            type="button"
                            onClick={() => onCreateQuotation(row)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 transition-colors"
                            title={`Sebut Harga PDF ${row.nama}`}
                            aria-label={`Sebut Harga PDF ${row.nama}`}
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onEditRow(row)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors"
                          aria-label={`Edit tempahan ${row.nama}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRow(row)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
                          aria-label={`Padam tempahan ${row.nama}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Padam</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Summary Footer */}
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              <span>
                Memaparkan <strong className="font-mono-num text-slate-900">{filteredBookings.length}</strong> daripada{' '}
                <strong className="font-mono-num text-slate-900">{allBookingRows.length}</strong> tempahan
              </span>
              <span>
                Jumlah dipaparkan:{' '}
                <strong className="font-mono-num text-emerald-700">
                  {formatRM(totalDisplayedAmount)}
                </strong>
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
