import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eraser,
  FileDown,
  FileText,
  Loader2,
  LogOut,
  Mail,
  PenTool,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { CONTACT_INFO } from '../data/homestayData';
import { SheetRowRecord, formatRM } from '../utils/sheetParser';
import {
  DEFAULT_QUOTATION_TERMS,
  QUOTATION_HEADER_IMAGE_PATH,
  QUOTATION_SIGNATORY_NAME,
  QUOTATION_SIGNATORY_ROLE,
  QuotationLineItem,
  buildQuotationFilename,
  calculateQuotationNights,
  formatIsoToDmy,
  generateQuotationPdf,
  generateQuotationPdfBytes,
} from '../utils/quotationPdf';
import {
  clearGmailAccessToken,
  getGmailAccessToken,
  initGmailAuth,
  sendEmailWithPdfAttachment,
  signInWithGmail,
  signOutGmail,
} from '../utils/gmailAuth';

interface QuotationGeneratorProps {
  sheetRows?: SheetRowRecord[];
  initialRow?: SheetRowRecord | null;
  onClearInitialRow?: () => void;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function addDaysIso(baseIso: string, days: number): string {
  const parts = baseIso.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return baseIso;
  const d = new Date(parts[0], parts[1] - 1, parts[2] + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function generateDefaultQuotationNo(seedNum?: number): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix =
    seedNum !== undefined
      ? String(seedNum).padStart(3, '0')
      : String(Math.floor(100 + Math.random() * 900));
  return `SH-${y}${m}${d}-${suffix}`;
}

function parseAmountInput(raw: string): number {
  const cleaned = raw.replace(/RM/gi, '').replace(/\s+/g, '').replace(/,/g, '.');
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : 0;
}

function createLineItem(
  butiran = '',
  kuantiti = 1,
  unit = 'Malam',
  hargaSeunit = 300
): QuotationLineItem {
  return {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    butiran,
    kuantiti,
    unit,
    hargaSeunit,
  };
}

export const QuotationGenerator: React.FC<QuotationGeneratorProps> = ({
  sheetRows = [],
  initialRow = null,
  onClearInitialRow,
}) => {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [noSebutHarga, setNoSebutHarga] = useState<string>(() => generateDefaultQuotationNo());
  const [tarikhIso, setTarikhIso] = useState<string>(todayIso);
  const [sahHinggaIso, setSahHinggaIso] = useState<string>(() => addDaysIso(todayIso, 14));
  const [namaPelanggan, setNamaPelanggan] = useState<string>('');
  const [noKadPengenalan, setNoKadPengenalan] = useState<string>('');
  const [noTelefonPelanggan, setNoTelefonPelanggan] = useState<string>('');
  const [alamatRasmi, setAlamatRasmi] = useState<string>('');
  const [emailPelanggan, setEmailPelanggan] = useState<string>('');
  const [tarikhMasukIso, setTarikhMasukIso] = useState<string>('');
  const [tarikhKeluarIso, setTarikhKeluarIso] = useState<string>('');
  const [items, setItems] = useState<QuotationLineItem[]>(() => [
    createLineItem('Penginapan SS Homestay (3 Bilik Air-Cond + Kolam Renang)', 1, 'Malam', 300),
  ]);
  const [diskaunStr, setDiskaunStr] = useState<string>('');
  const [catatanTerma, setCatatanTerma] = useState<string>(DEFAULT_QUOTATION_TERMS);
  const [selectedSheetRowId, setSelectedSheetRowId] = useState<string>('');

  // Quick-add typable item right inside Rekod Tempahan section
  const [quickItemButiran, setQuickItemButiran] = useState<string>('');
  const [quickItemKuantiti, setQuickItemKuantiti] = useState<string>('1');
  const [quickItemUnit, setQuickItemUnit] = useState<string>('Malam');
  const [quickItemHarga, setQuickItemHarga] = useState<string>('');

  // Optional digital signature canvas state
  const [showSignaturePad, setShowSignaturePad] = useState<boolean>(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef<boolean>(false);

  // Gmail OAuth & Direct Email Sending state (token kept strictly in memory)
  const [needsGmailAuth, setNeedsGmailAuth] = useState<boolean>(() => !getGmailAccessToken());
  const [gmailUser, setGmailUser] = useState<User | null>(null);
  const [isLoggingInGmail, setIsLoggingInGmail] = useState<boolean>(false);
  const [showEmailConfirmModal, setShowEmailConfirmModal] = useState<boolean>(false);
  const [emailSubject, setEmailSubject] = useState<string>('');
  const [emailBody, setEmailBody] = useState<string>('');
  const [sendingEmail, setSendingEmail] = useState<boolean>(false);
  const [emailSuccessMsg, setEmailSuccessMsg] = useState<string | null>(null);

  const [generating, setGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = initGmailAuth(
      (user) => {
        setGmailUser(user);
        setNeedsGmailAuth(false);
      },
      () => {
        setGmailUser(null);
        setNeedsGmailAuth(true);
      }
    );
    return unsubscribe;
  }, []);

  const bookingRows = useMemo(
    () =>
      [...sheetRows]
        .filter((r) => r.nama.trim().length > 0)
        .sort((a, b) => b.rowNumber - a.rowNumber),
    [sheetRows]
  );

  const nights = useMemo(
    () => calculateQuotationNights(tarikhMasukIso, tarikhKeluarIso),
    [tarikhMasukIso, tarikhKeluarIso]
  );

  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, it) => sum + (Number.isFinite(it.kuantiti) ? it.kuantiti : 0) * (Number.isFinite(it.hargaSeunit) ? it.hargaSeunit : 0),
        0
      ),
    [items]
  );

  const diskaunNum = useMemo(() => parseAmountInput(diskaunStr), [diskaunStr]);
  const grandTotal = useMemo(
    () => Math.max(0, Math.round((subtotal - diskaunNum) * 100) / 100),
    [subtotal, diskaunNum]
  );

  const applySheetRow = (row: SheetRowRecord) => {
    setNoSebutHarga(generateDefaultQuotationNo(row.rowNumber));
    const today = getTodayIso();
    setTarikhIso(today);
    setSahHinggaIso(addDaysIso(today, 14));
    setNamaPelanggan(row.nama);
    setNoTelefonPelanggan(row.noTelefon || '');
    setTarikhMasukIso(row.tarikhMasukIso);
    setTarikhKeluarIso(row.tarikhKeluarIso);

    const rowNights = Math.max(1, calculateQuotationNights(row.tarikhMasukIso, row.tarikhKeluarIso));
    const unitCode = row.pilihanCode;
    let desc = 'Penginapan SS Homestay (3 Bilik Air-Cond + Kolam Renang)';
    let defaultRate = 300;
    if (unitCode === 'R') {
      desc = 'Penginapan SS Roomstay (1 Bilik Queen + Kolam Renang)';
      defaultRate = 130;
    } else if (unitCode === 'H+R') {
      desc = 'Penginapan Kombo SS Homestay & Roomstay (4 Bilik + Kolam Renang)';
      defaultRate = 400;
    } else if (row.pilihanLabel) {
      desc = `Penginapan ${row.pilihanLabel}`;
    }

    const perNight =
      row.jumlah > 0 ? Math.round((row.jumlah / rowNights) * 100) / 100 : defaultRate;

    setItems([createLineItem(desc, rowNights, 'Malam', perNight)]);
    setDiskaunStr('');
    setSelectedSheetRowId(row.id);
    setErrorMsg(null);
  };

  useEffect(() => {
    if (initialRow) {
      applySheetRow(initialRow);
      onClearInitialRow?.();
    }
  }, [initialRow, onClearInitialRow]);

  const handleAddPresetItem = (butiran: string, hargaSeunit: number, unit = 'Malam') => {
    const qty = unit === 'Malam' && nights > 0 ? nights : 1;
    setItems((prev) => [...prev, createLineItem(butiran, qty, unit, hargaSeunit)]);
  };

  const handleAddQuickTypedItem = () => {
    const desc = quickItemButiran.trim();
    if (!desc) {
      setErrorMsg('Sila taip nama / butiran item yang ingin ditambah.');
      return;
    }
    const qty = Math.max(1, Number.parseInt(quickItemKuantiti, 10) || 1);
    const unit = quickItemUnit.trim() || 'Unit';
    const price = parseAmountInput(quickItemHarga);
    setItems((prev) => [...prev, createLineItem(desc, qty, unit, price)]);
    setQuickItemButiran('');
    setQuickItemKuantiti('1');
    setQuickItemHarga('');
    setErrorMsg(null);
  };

  const handleUpdateItem = (id: string, patch: Partial<QuotationLineItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  };

  const handleSyncNightsToItems = () => {
    if (nights <= 0) return;
    setItems((prev) =>
      prev.map((it) =>
        it.unit.trim().toLowerCase() === 'malam' ? { ...it, kuantiti: nights } : it
      )
    );
  };

  // Signature canvas pointer helpers
  const getCanvasCoords = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getCanvasCoords(e);
    isDrawingRef.current = true;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      setSignatureDataUrl(canvas.toDataURL('image/png'));
    }
  };

  const handleClearSignature = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setSignatureDataUrl(null);
  };

  const handleResetForm = () => {
    const today = getTodayIso();
    setNoSebutHarga(generateDefaultQuotationNo());
    setTarikhIso(today);
    setSahHinggaIso(addDaysIso(today, 14));
    setNamaPelanggan('');
    setNoKadPengenalan('');
    setNoTelefonPelanggan('');
    setAlamatRasmi('');
    setEmailPelanggan('');
    setTarikhMasukIso('');
    setTarikhKeluarIso('');
    setItems([
      createLineItem('Penginapan SS Homestay (3 Bilik Air-Cond + Kolam Renang)', 1, 'Malam', 300),
    ]);
    setDiskaunStr('');
    setCatatanTerma(DEFAULT_QUOTATION_TERMS);
    setSelectedSheetRowId('');
    setErrorMsg(null);
    setEmailSuccessMsg(null);
  };

  const buildQuotationPayload = () => ({
    noSebutHarga,
    tarikhIso,
    sahHinggaIso,
    namaPelanggan,
    noKadPengenalan,
    noTelefonPelanggan,
    alamatRasmi,
    emailPelanggan,
    tarikhMasukIso,
    tarikhKeluarIso,
    items,
    diskaun: diskaunNum,
    catatanTerma,
    signatureDataUrl,
  });

  const validateBeforeOutput = (): boolean => {
    if (!noSebutHarga.trim()) {
      setErrorMsg('Sila masukkan No. Sebut Harga.');
      return false;
    }
    if (!tarikhIso) {
      setErrorMsg('Sila pilih Tarikh Sebut Harga.');
      return false;
    }
    if (!namaPelanggan.trim()) {
      setErrorMsg('Sila masukkan Nama Pelanggan / Organisasi.');
      return false;
    }
    if (tarikhMasukIso && tarikhKeluarIso && tarikhKeluarIso < tarikhMasukIso) {
      setErrorMsg('Tarikh Keluar tidak boleh lebih awal daripada Tarikh Masuk.');
      return false;
    }
    const validItems = items.filter((it) => it.butiran.trim().length > 0 && it.kuantiti > 0);
    if (validItems.length === 0) {
      setErrorMsg('Sila masukkan sekurang-kurangnya satu item butiran sebut harga.');
      return false;
    }
    setErrorMsg(null);
    return true;
  };

  const handleDownloadPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateBeforeOutput()) return;
    setGenerating(true);
    try {
      await generateQuotationPdf(buildQuotationPayload());
    } catch (err) {
      console.error('Gagal menjana PDF sebut harga:', err);
      setErrorMsg('Gagal menjana fail PDF Sebut Harga. Sila cuba semula.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDirectPrint = () => {
    if (!validateBeforeOutput()) return;
    window.print();
  };

  const handleGmailSignIn = async () => {
    setIsLoggingInGmail(true);
    setErrorMsg(null);
    try {
      const result = await signInWithGmail();
      setGmailUser(result.user);
      setNeedsGmailAuth(false);
    } catch (err) {
      console.error('Ralat log masuk Gmail:', err);
      setErrorMsg(
        'Log masuk Google dibatalkan atau gagal. Sila cuba semula untuk menghantar PDF melalui Gmail.'
      );
    } finally {
      setIsLoggingInGmail(false);
    }
  };

  const handleGmailSignOut = async () => {
    await signOutGmail();
    setGmailUser(null);
    setNeedsGmailAuth(true);
  };

  const handleOpenEmailConfirm = () => {
    setEmailSuccessMsg(null);
    if (!validateBeforeOutput()) return;

    const recipient = emailPelanggan.trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      setErrorMsg('Sila masukkan alamat e-Mail penerima yang sah untuk menghantar PDF.');
      return;
    }

    if (!getGmailAccessToken() || needsGmailAuth) {
      setErrorMsg(
        'Sila klik butang "Sign in with Google" di bawah terlebih dahulu untuk menghantar PDF melalui Gmail.'
      );
      return;
    }

    const stayLine =
      tarikhMasukIso || tarikhKeluarIso
        ? `Tarikh Menginap: ${formatIsoToDmy(tarikhMasukIso)}${
            tarikhKeluarIso ? ` hingga ${formatIsoToDmy(tarikhKeluarIso)}` : ''
          }${nights > 0 ? ` (${nights} Malam)` : ''}\n`
        : '';

    setEmailSubject(
      `Sebut Harga Rasmi SS Homestay & Roomstay — ${noSebutHarga.trim() || 'Quotation'}`
    );
    setEmailBody(
      [
        `Assalamualaikum / Salam Sejahtera ${namaPelanggan.trim()},`,
        '',
        'Bersama-sama ini dilampirkan fail PDF Sebut Harga Rasmi daripada SS Homestay & Roomstay Kota Bharu untuk rujukan pihak tuan/puan.',
        '',
        `No. Sebut Harga: ${noSebutHarga.trim()}`,
        `Tarikh: ${formatIsoToDmy(tarikhIso)}`,
        stayLine ? stayLine.trimEnd() : null,
        `Jumlah Besar: ${formatRM(grandTotal)}`,
        '',
        'Sekiranya ada sebarang pertanyaan atau untuk pengesahan tempahan, sila hubungi kami di talian ' +
          CONTACT_INFO.phoneDisplay +
          '.',
        '',
        'Terima kasih.',
        '',
        QUOTATION_SIGNATORY_NAME,
        QUOTATION_SIGNATORY_ROLE,
        'SS Homestay & Roomstay, Kota Bharu, Kelantan',
      ]
        .filter((line) => line !== null)
        .join('\n')
    );

    setShowEmailConfirmModal(true);
  };

  const handleConfirmSendEmail = async () => {
    const token = getGmailAccessToken();
    if (!token) {
      setShowEmailConfirmModal(false);
      setNeedsGmailAuth(true);
      setErrorMsg('Sesi Gmail telah tamat. Sila log masuk Google semula.');
      return;
    }

    setSendingEmail(true);
    setErrorMsg(null);
    try {
      const { pdfBytes, filename } = await generateQuotationPdfBytes(buildQuotationPayload());
      const res = await sendEmailWithPdfAttachment({
        accessToken: token,
        to: emailPelanggan.trim(),
        subject:
          emailSubject.trim() || `Sebut Harga Rasmi SS Homestay & Roomstay (${noSebutHarga.trim()})`,
        bodyText: emailBody.trim(),
        pdfBytes,
        filename,
      });

      if (!res.ok) {
        if (res.authExpired) {
          clearGmailAccessToken();
          setNeedsGmailAuth(true);
          setShowEmailConfirmModal(false);
        }
        setErrorMsg(res.error || 'Gagal menghantar e-mel PDF melalui Gmail.');
        return;
      }

      setShowEmailConfirmModal(false);
      setEmailSuccessMsg(
        `Fail PDF Sebut Harga (${filename}) berjaya dihantar terus ke e-mel ${emailPelanggan.trim()}!`
      );
    } catch (err) {
      console.error('Gagal menghantar PDF sebut harga ke e-mel:', err);
      setErrorMsg('Ralat semasa menjana atau menghantar PDF ke e-mel. Sila cuba semula.');
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-12 print:hidden">
        {/* Left: Borang Sebut Harga */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-700 text-white">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold tracking-tight text-slate-900">
                  Borang Sebut Harga Rasmi (PDF)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Lengkapkan maklumat pelanggan dan butiran penginapan untuk menjana PDF Sebut Harga
                  berserta header paparan hadapan web dan tandatangan pengurus.
                </p>
              </div>
            </div>
          </div>

          {/* Rekod Tempahan: Auto-Fill + Tambah Item Boleh Ditaip */}
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-3">
            {bookingRows.length > 0 && (
              <div>
                <label
                  htmlFor="quotation-sheet-picker"
                  className="block text-xs font-bold text-emerald-900"
                >
                  Isi Pantas daripada Rekod Tempahan (Pilihan)
                </label>
                <select
                  id="quotation-sheet-picker"
                  value={selectedSheetRowId}
                  onChange={(e) => {
                    const found = bookingRows.find((r) => r.id === e.target.value);
                    if (found) applySheetRow(found);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="">-- Pilih rekod tetamu untuk auto-isi sebut harga --</option>
                  {bookingRows.map((row) => (
                    <option key={row.id} value={row.id}>
                      #{row.rowNumber} · {row.nama}
                      {row.tarikhMasukDisplay ? ` (${row.tarikhMasukDisplay})` : ''}
                      {row.jumlah > 0 ? ` — ${formatRM(row.jumlah)}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Tambah Item Boleh Ditaip terus di ruangan Rekod Tempahan */}
            <div className={bookingRows.length > 0 ? 'border-t border-emerald-200 pt-3' : ''}>
              <label
                htmlFor="quick-typed-item"
                className="block text-xs font-bold text-emerald-900"
              >
                Tambah Item Rekod Tempahan (Taip Sendiri)
              </label>
              <div className="mt-1.5 space-y-2">
                <input
                  id="quick-typed-item"
                  type="text"
                  value={quickItemButiran}
                  onChange={(e) => setQuickItemButiran(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddQuickTypedItem();
                    }
                  }}
                  placeholder="Taip item / butiran tempahan (cth: Tambahan Tilam, Set BBQ, Caj Lewat...)"
                  className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                />
                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-3">
                    <input
                      type="number"
                      min={1}
                      aria-label="Kuantiti item baharu"
                      value={quickItemKuantiti}
                      onChange={(e) => setQuickItemKuantiti(e.target.value)}
                      placeholder="Qty"
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono-num text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="text"
                      aria-label="Unit item baharu"
                      value={quickItemUnit}
                      onChange={(e) => setQuickItemUnit(e.target.value)}
                      placeholder="Unit"
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Harga seunit RM item baharu"
                      value={quickItemHarga}
                      onChange={(e) => setQuickItemHarga(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddQuickTypedItem();
                        }
                      }}
                      placeholder="RM"
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono-num text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-3">
                    <button
                      type="button"
                      onClick={handleAddQuickTypedItem}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Tambah</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <form onSubmit={handleDownloadPdf} className="mt-5 space-y-4">
            {/* No. Sebut Harga, Tarikh & Sah Sehingga */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor="sh-no"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    No. Sebut Harga <span className="text-rose-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setNoSebutHarga(generateDefaultQuotationNo())}
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-700 hover:underline"
                    title="Jana nombor sebut harga baharu"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>Baru</span>
                  </button>
                </div>
                <input
                  id="sh-no"
                  type="text"
                  required
                  value={noSebutHarga}
                  onChange={(e) => setNoSebutHarga(e.target.value)}
                  placeholder="SH-20261208-001"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs font-semibold text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>

              <div>
                <label htmlFor="sh-tarikh" className="block text-xs font-semibold text-slate-700">
                  Tarikh <span className="text-rose-600">*</span>
                </label>
                <input
                  id="sh-tarikh"
                  type="date"
                  required
                  value={tarikhIso}
                  onChange={(e) => {
                    setTarikhIso(e.target.value);
                    if (e.target.value) setSahHinggaIso(addDaysIso(e.target.value, 14));
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono-num text-xs text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>

              <div>
                <label htmlFor="sh-sah" className="block text-xs font-semibold text-slate-700">
                  Sah Sehingga
                </label>
                <input
                  id="sh-sah"
                  type="date"
                  value={sahHinggaIso}
                  min={tarikhIso || undefined}
                  onChange={(e) => setSahHinggaIso(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono-num text-xs text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>
            </div>

            {/* Maklumat Pelanggan: Nama, No. Kad Pengenalan, No. Telefon & e-Mail */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sh-nama" className="block text-xs font-semibold text-slate-700">
                  Nama Pelanggan / Organisasi <span className="text-rose-600">*</span>
                </label>
                <input
                  id="sh-nama"
                  type="text"
                  required
                  value={namaPelanggan}
                  onChange={(e) => setNamaPelanggan(e.target.value)}
                  placeholder="Contoh: En. Mohd Faizal / Jabatan Pendidikan"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>

              <div>
                <label htmlFor="sh-ic" className="block text-xs font-semibold text-slate-700">
                  No. Kad Pengenalan
                </label>
                <input
                  id="sh-ic"
                  type="text"
                  value={noKadPengenalan}
                  onChange={(e) => setNoKadPengenalan(e.target.value)}
                  placeholder="Contoh: 880512-03-5421"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sh-tel" className="block text-xs font-semibold text-slate-700">
                  No. Telefon Pelanggan
                </label>
                <input
                  id="sh-tel"
                  type="tel"
                  value={noTelefonPelanggan}
                  onChange={(e) => setNoTelefonPelanggan(e.target.value)}
                  placeholder="Contoh: 012-345 6789"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>

              <div>
                <label htmlFor="sh-email" className="block text-xs font-semibold text-slate-700">
                  e-Mail Penerima PDF
                </label>
                <input
                  id="sh-email"
                  type="email"
                  value={emailPelanggan}
                  onChange={(e) => setEmailPelanggan(e.target.value)}
                  placeholder="Contoh: pelanggan@gmail.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sh-alamat" className="block text-xs font-semibold text-slate-700">
                Alamat Rasmi
              </label>
              <textarea
                id="sh-alamat"
                rows={2}
                value={alamatRasmi}
                onChange={(e) => setAlamatRasmi(e.target.value)}
                placeholder="Contoh: Lot 123, Jalan Sultan Yahya Petra, 15200 Kota Bharu, Kelantan"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
              />
            </div>

            {/* Tarikh Masuk & Tarikh Keluar (Optional) */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sh-masuk" className="block text-xs font-semibold text-slate-700">
                  Tarikh Masuk (Pilihan)
                </label>
                <input
                  id="sh-masuk"
                  type="date"
                  value={tarikhMasukIso}
                  onChange={(e) => setTarikhMasukIso(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="sh-keluar" className="block text-xs font-semibold text-slate-700">
                    Tarikh Keluar{' '}
                    {nights > 0 && (
                      <span className="font-mono-num text-emerald-700">({nights} malam)</span>
                    )}
                  </label>
                  {nights > 0 && (
                    <button
                      type="button"
                      onClick={handleSyncNightsToItems}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline"
                    >
                      Guna {nights} mlm
                    </button>
                  )}
                </div>
                <input
                  id="sh-keluar"
                  type="date"
                  min={tarikhMasukIso || undefined}
                  value={tarikhKeluarIso}
                  onChange={(e) => setTarikhKeluarIso(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
                />
              </div>
            </div>

            {/* Senarai Item Sebut Harga */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-800">
                  Butiran / Item Sebut Harga <span className="text-rose-600">*</span>
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleAddPresetItem(
                        'Penginapan SS Homestay (3 Bilik Air-Cond + Kolam Renang)',
                        300,
                        'Malam'
                      )
                    }
                    className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                  >
                    + Homestay
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleAddPresetItem(
                        'Penginapan SS Roomstay (1 Bilik Queen + Kolam Renang)',
                        130,
                        'Malam'
                      )
                    }
                    className="rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 transition-colors"
                  >
                    + Roomstay
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleAddPresetItem(
                        'Penginapan Kombo SS Homestay & Roomstay (4 Bilik)',
                        400,
                        'Malam'
                      )
                    }
                    className="rounded-md border border-purple-200 bg-purple-50 px-2 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100 transition-colors"
                  >
                    + Kombo
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddPresetItem('', 0, 'Unit')}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Item Lain</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-200 bg-white p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <label
                          htmlFor={`sh-item-desc-${item.id}`}
                          className="block text-[11px] font-semibold text-slate-500"
                        >
                          Item #{idx + 1} — Butiran
                        </label>
                        <input
                          id={`sh-item-desc-${item.id}`}
                          type="text"
                          value={item.butiran}
                          onChange={(e) => handleUpdateItem(item.id, { butiran: e.target.value })}
                          placeholder="Contoh: Penginapan SS Homestay / Set BBQ"
                          className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-700 focus:outline-none"
                        />
                      </div>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          className="mt-5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors"
                          title="Buang item ini"
                          aria-label={`Buang item ${idx + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label
                          htmlFor={`sh-item-qty-${item.id}`}
                          className="block text-[11px] font-semibold text-slate-500"
                        >
                          Kuantiti
                        </label>
                        <input
                          id={`sh-item-qty-${item.id}`}
                          type="number"
                          min={1}
                          step="1"
                          value={item.kuantiti}
                          onChange={(e) =>
                            handleUpdateItem(item.id, {
                              kuantiti: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono-num text-xs text-slate-900 focus:border-indigo-700 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`sh-item-unit-${item.id}`}
                          className="block text-[11px] font-semibold text-slate-500"
                        >
                          Unit
                        </label>
                        <input
                          id={`sh-item-unit-${item.id}`}
                          type="text"
                          value={item.unit}
                          onChange={(e) => handleUpdateItem(item.id, { unit: e.target.value })}
                          placeholder="Malam"
                          className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-700 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`sh-item-price-${item.id}`}
                          className="block text-[11px] font-semibold text-slate-500"
                        >
                          Harga Seunit (RM)
                        </label>
                        <input
                          id={`sh-item-price-${item.id}`}
                          type="number"
                          min={0}
                          step="0.01"
                          value={item.hargaSeunit}
                          onChange={(e) =>
                            handleUpdateItem(item.id, {
                              hargaSeunit: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono-num text-xs font-semibold text-slate-900 focus:border-indigo-700 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Diskaun & Live Grand Total */}
              <div className="grid gap-3 sm:grid-cols-2 border-t border-slate-200 pt-3 items-end">
                <div>
                  <label htmlFor="sh-diskaun" className="block text-xs font-semibold text-slate-700">
                    Diskaun / Potongan (RM)
                  </label>
                  <input
                    id="sh-diskaun"
                    type="text"
                    inputMode="decimal"
                    value={diskaunStr}
                    onChange={(e) => setDiskaunStr(e.target.value)}
                    placeholder="0 (Pilihan)"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-indigo-700 focus:outline-none"
                  />
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                    Jumlah Besar Sebut Harga
                  </p>
                  <p className="font-mono-num text-lg font-extrabold text-emerald-700">
                    {formatRM(grandTotal)}
                  </p>
                </div>
              </div>
            </div>

            {/* Catatan & Terma */}
            <div>
              <label htmlFor="sh-terma" className="block text-xs font-semibold text-slate-700">
                Catatan &amp; Terma Sebut Harga
              </label>
              <textarea
                id="sh-terma"
                rows={4}
                value={catatanTerma}
                onChange={(e) => setCatatanTerma(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-700/20"
              />
            </div>

            {/* Ruangan Tandatangan Pengurus */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    Tandatangan: {QUOTATION_SIGNATORY_NAME}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {QUOTATION_SIGNATORY_ROLE} — Boleh lakar tandatangan digital atau biarkan kosong
                    untuk tandatangan bertulis tangan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSignaturePad((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <PenTool className="h-3.5 w-3.5" />
                  <span>{showSignaturePad ? 'Sembunyi Pad' : 'Tandatangan Digital'}</span>
                </button>
              </div>

              {showSignaturePad && (
                <div className="mt-3 space-y-2">
                  <canvas
                    ref={canvasRef}
                    width={420}
                    height={130}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerLeave={handlePointerUp}
                    className="w-full h-32 rounded-lg border border-dashed border-slate-400 bg-white touch-none cursor-crosshair"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Lakar tandatangan menggunakan tetikus atau jari di kotak atas.</span>
                    <button
                      type="button"
                      onClick={handleClearSignature}
                      className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline"
                    >
                      <Eraser className="h-3 w-3" />
                      <span>Padam</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Sambungan Gmail untuk Hantar PDF Terus ke e-Mail */}
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  <Mail className="h-4 w-4 shrink-0 text-blue-700 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Hantar PDF Sebut Harga Terus ke e-Mail (Gmail)
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {needsGmailAuth
                        ? 'Log masuk akaun Google anda untuk menghantar fail PDF terus ke alamat e-Mail pelanggan.'
                        : `Disambungkan sebagai ${gmailUser?.email || 'Akaun Google Aktif'}`}
                    </p>
                  </div>
                </div>

                {needsGmailAuth ? (
                  <button
                    type="button"
                    onClick={handleGmailSignIn}
                    disabled={isLoggingInGmail}
                    className="inline-flex items-center gap-2.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                    <span>{isLoggingInGmail ? 'Menyambung...' : 'Sign in with Google'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleGmailSignOut}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="h-3 w-3" />
                    <span>Log Keluar Gmail</span>
                  </button>
                )}
              </div>
            </div>

            {emailSuccessMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                <span>{emailSuccessMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={handleResetForm}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Kosongkan</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDirectPrint}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="h-4 w-4" />
                  <span>Cetak</span>
                </button>
                <button
                  type="submit"
                  disabled={generating}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  {generating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Menjana PDF...</span>
                    </>
                  ) : (
                    <>
                      <FileDown className="h-4 w-4" />
                      <span>Muat Turun PDF</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleOpenEmailConfirm}
                  disabled={sendingEmail}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="h-4 w-4" />
                  <span>Hantar PDF ke e-Mail</span>
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Right: Live A4 Quotation Preview */}
        <section className="lg:col-span-6">
          <div className="rounded-xl border border-slate-200 bg-slate-100/80 p-3 sm:p-5">
            <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
              Pratonton Sebut Harga Rasmi (A4)
            </p>
            <QuotationPreviewSheet
              noSebutHarga={noSebutHarga}
              tarikhIso={tarikhIso}
              sahHinggaIso={sahHinggaIso}
              namaPelanggan={namaPelanggan}
              noKadPengenalan={noKadPengenalan}
              noTelefonPelanggan={noTelefonPelanggan}
              alamatRasmi={alamatRasmi}
              emailPelanggan={emailPelanggan}
              tarikhMasukIso={tarikhMasukIso}
              tarikhKeluarIso={tarikhKeluarIso}
              nights={nights}
              items={items}
              subtotal={subtotal}
              diskaun={diskaunNum}
              grandTotal={grandTotal}
              catatanTerma={catatanTerma}
              signatureDataUrl={signatureDataUrl}
            />
          </div>
        </section>
      </div>

      {/* Mandatory Confirmation Modal before sending PDF email via Gmail */}
      {showEmailConfirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-send-email-title"
        >
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-emerald-50/70 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 border border-emerald-200">
                  <Send className="h-4 w-4" />
                </div>
                <div>
                  <h3 id="confirm-send-email-title" className="text-base font-bold text-slate-900">
                    Sahkan Penghantaran E-mel PDF
                  </h3>
                  <p className="text-xs text-slate-600">
                    Semak maklumat penerima dan lampiran sebelum dihantar melalui Gmail.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEmailConfirmModal(false)}
                disabled={sendingEmail}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 transition-colors"
                aria-label="Tutup pengesahan e-mel"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Penghantar (Gmail)</span>
                  <span className="font-mono-num font-semibold text-slate-800">
                    {gmailUser?.email || 'Akaun Google Anda'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Penerima (Kepada)</span>
                  <span className="font-mono-num font-bold text-slate-900">
                    {emailPelanggan.trim()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Lampiran PDF</span>
                  <span className="font-mono-num font-semibold text-indigo-700">
                    {buildQuotationFilename(noSebutHarga, namaPelanggan)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Jumlah Sebut Harga</span>
                  <span className="font-mono-num font-bold text-emerald-700">
                    {formatRM(grandTotal)}
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-email-subject"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Subjek E-mel
                </label>
                <input
                  id="confirm-email-subject"
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="confirm-email-body"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Kandungan Mesej E-mel
                </label>
                <textarea
                  id="confirm-email-body"
                  rows={6}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowEmailConfirmModal(false)}
                  disabled={sendingEmail}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSendEmail}
                  disabled={sendingEmail}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors"
                >
                  {sendingEmail ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Menghantar PDF...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      <span>Sahkan &amp; Hantar E-mel</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Print-Only Full A4 Quotation Sheet */}
      <div className="hidden print:block">
        <QuotationPreviewSheet
          noSebutHarga={noSebutHarga}
          tarikhIso={tarikhIso}
          sahHinggaIso={sahHinggaIso}
          namaPelanggan={namaPelanggan}
          noKadPengenalan={noKadPengenalan}
          noTelefonPelanggan={noTelefonPelanggan}
          alamatRasmi={alamatRasmi}
          emailPelanggan={emailPelanggan}
          tarikhMasukIso={tarikhMasukIso}
          tarikhKeluarIso={tarikhKeluarIso}
          nights={nights}
          items={items}
          subtotal={subtotal}
          diskaun={diskaunNum}
          grandTotal={grandTotal}
          catatanTerma={catatanTerma}
          signatureDataUrl={signatureDataUrl}
          isPrintSheet
        />
      </div>
    </>
  );
};

interface QuotationPreviewSheetProps {
  noSebutHarga: string;
  tarikhIso: string;
  sahHinggaIso: string;
  namaPelanggan: string;
  noKadPengenalan: string;
  noTelefonPelanggan: string;
  alamatRasmi: string;
  emailPelanggan: string;
  tarikhMasukIso: string;
  tarikhKeluarIso: string;
  nights: number;
  items: QuotationLineItem[];
  subtotal: number;
  diskaun: number;
  grandTotal: number;
  catatanTerma: string;
  signatureDataUrl: string | null;
  isPrintSheet?: boolean;
}

const QuotationPreviewSheet: React.FC<QuotationPreviewSheetProps> = ({
  noSebutHarga,
  tarikhIso,
  sahHinggaIso,
  namaPelanggan,
  noKadPengenalan,
  noTelefonPelanggan,
  alamatRasmi,
  emailPelanggan,
  tarikhMasukIso,
  tarikhKeluarIso,
  nights,
  items,
  subtotal,
  diskaun,
  grandTotal,
  catatanTerma,
  signatureDataUrl,
  isPrintSheet = false,
}) => {
  const displayItems = items.filter((it) => it.butiran.trim().length > 0);

  return (
    <div
      className={`overflow-hidden rounded-lg bg-white text-slate-900 ${
        isPrintSheet ? 'border-0 p-2' : 'border border-slate-200 shadow-sm'
      }`}
    >
      <div className="p-4 sm:p-6 space-y-4">
        {/* Official A4 Quotation Header Banner */}
        <div className="overflow-hidden rounded-md bg-white">
          <img
            src={QUOTATION_HEADER_IMAGE_PATH}
            alt="Header Rasmi SS Homestay & Roomstay — Kota Bharu, Kelantan"
            className="block w-full h-auto"
          />
        </div>

        {/* Document Title Strip */}
        <div className="rounded-md border border-purple-200 bg-purple-50 py-2 text-center">
          <p className="font-display text-xs sm:text-sm font-extrabold tracking-wider text-purple-900">
            SEBUT HARGA RASMI (QUOTATION)
          </p>
        </div>

        {/* Customer & Quotation Meta Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
          <div className="sm:col-span-7 rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-purple-800">Kepada:</p>
            <p className="text-sm font-bold text-slate-900">
              {namaPelanggan.trim() || 'Nama Pelanggan / Organisasi'}
            </p>
            {noKadPengenalan.trim() && (
              <p className="font-mono-num text-[11px] text-slate-700">
                No. KP: {noKadPengenalan.trim()}
              </p>
            )}
            {noTelefonPelanggan.trim() && (
              <p className="font-mono-num text-[11px] text-slate-600">
                Tel: {noTelefonPelanggan.trim()}
              </p>
            )}
            {emailPelanggan.trim() && (
              <p className="text-[11px] text-slate-600 break-all">
                E-mel: {emailPelanggan.trim()}
              </p>
            )}
            {alamatRasmi.trim() && (
              <p className="text-[11px] text-slate-600 whitespace-pre-line">
                Alamat Rasmi: {alamatRasmi.trim()}
              </p>
            )}
            {(tarikhMasukIso || tarikhKeluarIso) && (
              <p className="font-mono-num text-[11px] font-medium text-slate-700 pt-0.5">
                Menginap: {formatIsoToDmy(tarikhMasukIso)}
                {tarikhKeluarIso ? ` → ${formatIsoToDmy(tarikhKeluarIso)}` : ''}
                {nights > 0 ? ` (${nights} Malam)` : ''}
              </p>
            )}
          </div>

          <div className="sm:col-span-5 rounded-md border border-slate-200 bg-white p-3 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-500">No. Sebut Harga:</span>
              <span className="font-mono-num font-bold text-slate-900">
                {noSebutHarga.trim() || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-500">Tarikh:</span>
              <span className="font-mono-num font-bold text-slate-900">
                {formatIsoToDmy(tarikhIso)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-500">Sah Sehingga:</span>
              <span className="font-mono-num font-bold text-slate-900">
                {sahHinggaIso ? formatIsoToDmy(sahHinggaIso) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-500">Hubungi:</span>
              <span className="font-mono-num font-bold text-slate-900">
                {CONTACT_INFO.phoneDisplay}
              </span>
            </div>
          </div>
        </div>

        {/* Line Items Table */}
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-purple-800 text-white text-[11px]">
                <th className="py-2 px-2.5 text-center w-9">Bil</th>
                <th className="py-2 px-2.5">Butiran / Perkhidmatan</th>
                <th className="py-2 px-2.5 text-center whitespace-nowrap">Kuantiti</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Harga Seunit</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Jumlah</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {displayItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-slate-400">
                    Tiada item dimasukkan
                  </td>
                </tr>
              ) : (
                displayItems.map((it, idx) => (
                  <tr key={it.id} className={idx % 2 === 0 ? 'bg-slate-50/70' : 'bg-white'}>
                    <td className="py-2 px-2.5 text-center font-mono-num text-slate-600">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-2.5 font-medium text-slate-900">{it.butiran}</td>
                    <td className="py-2 px-2.5 text-center font-mono-num text-slate-700 whitespace-nowrap">
                      {it.kuantiti} {it.unit || 'Unit'}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {formatRM(it.hargaSeunit)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                      {formatRM(it.kuantiti * it.hargaSeunit)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Totals Summary */}
        <div className="flex justify-end">
          <div className="w-full sm:w-64 space-y-1.5 text-xs">
            <div className="flex items-center justify-between px-1">
              <span className="text-slate-600">Jumlah Kecil:</span>
              <span className="font-mono-num font-bold text-slate-900">{formatRM(subtotal)}</span>
            </div>
            {diskaun > 0 && (
              <div className="flex items-center justify-between px-1">
                <span className="text-slate-600">Diskaun:</span>
                <span className="font-mono-num font-bold text-rose-700">
                  -{formatRM(diskaun)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between rounded-lg border-2 border-emerald-600 bg-emerald-50/80 px-3 py-2.5">
              <span className="text-[11px] font-extrabold text-emerald-900">JUMLAH BESAR</span>
              <span className="font-mono-num text-base sm:text-lg font-extrabold text-emerald-700">
                {formatRM(grandTotal)}
              </span>
            </div>
          </div>
        </div>

        {/* Terms & Manager Signature */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-3 border-t border-slate-100 items-end">
          <div className="sm:col-span-6">
            {catatanTerma.trim() && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-800">
                  Catatan &amp; Terma Sebut Harga:
                </p>
                <p className="mt-1 whitespace-pre-line text-[10px] leading-relaxed text-slate-600">
                  {catatanTerma.trim()}
                </p>
              </div>
            )}
          </div>

          <div className="sm:col-span-6 flex sm:justify-end">
            <div className="w-full sm:w-64 text-left">
              <p className="text-[11px] text-slate-600">Disediakan &amp; Disahkan oleh,</p>
              <div className="mt-1.5 flex h-16 items-end pb-1">
                {signatureDataUrl ? (
                  <img
                    src={signatureDataUrl}
                    alt={`Tandatangan ${QUOTATION_SIGNATORY_NAME}`}
                    className="max-h-14 w-auto object-contain"
                  />
                ) : (
                  <div className="h-14" />
                )}
              </div>
              <div className="border-t border-slate-500 pt-1.5">
                <p className="text-xs font-bold text-slate-900 leading-snug">
                  {QUOTATION_SIGNATORY_NAME}
                </p>
                <p className="text-[11px] text-slate-600">{QUOTATION_SIGNATORY_ROLE}</p>
                <p className="text-[10px] text-slate-500">SS Homestay &amp; Roomstay, Kota Bharu</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 pt-2.5 text-center text-[10px] text-slate-400">
          Ss Homestay &amp; Roomstay · {CONTACT_INFO.address}
        </div>
      </div>
    </div>
  );
};
