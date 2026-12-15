import React, { useState, useMemo } from 'react';
import { latestOrderMonth } from '../services/salesPeriod';
import { useSearchHandoff } from '../hooks/useSearchHandoff';
import {
  Plus,
  Upload,
  Search,
  Filter,
  Receipt,
  CheckCircle,
  XCircle,
  Ban,
  Clock,
  AlertCircle,
  ChevronDown,
  DollarSign,
  ArrowRight,
  User,
  Eye,
  Trash2,
  FileText,
  Edit3,
  Calendar,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Order, PaymentStatus, OrderStatus, SalesChannelName, orderSortComparator, getLocalDateString } from '../types';
import { ReceiptModal } from '../components/ReceiptModal';
import { EditOrderModal } from '../components/EditOrderModal';
import { useCashBank } from '../hooks/useCashBank';
import { cancelledOrderFeeRefunds } from '../services/cashLedger';

export const SalesView: React.FC = () => {
  const {
    orders,
    channels,
    isOwner,
    setQuickOrderModalOpen,
    requestCancelOrder,
    approveCancelOrder,
    rejectCancelOrder,
    deleteOrder,
    setCurrentView,
  } = useApp();

  const {
    cashAccounts,
    cashMutations,
    defaultAccount,
    handleSalesPaymentSaved,
    handleSalesRefund,
    potongSaldo,
  } = useCashBank();

  const todayStr = getLocalDateString();
  const currentMonthStr = todayStr.substring(0, 7);

  // Search & Basic Filters
  const [searchQuery, setSearchQuery] = useState('');
  useSearchHandoff('sales', setSearchQuery);
  const [selectedChannel, setSelectedChannel] = useState<string>('ALL');
  const [selectedStatusBayar, setSelectedStatusBayar] = useState<string>('ALL');
  const [selectedStatusOrder, setSelectedStatusOrder] = useState<string>('ALL');

  // Period / Date Filters
  const [periodType, setPeriodType] = useState<'all' | 'month' | 'custom' | 'today' | '7days' | '30days'>('month');
  const [selectedMonth, setSelectedMonthState] = useState<string>(() => latestOrderMonth(orders, currentMonthStr));
  /** Setelah pengguna memilih bulan sendiri, bulan tidak lagi berpindah otomatis saat data order dimuat ulang. */
  const monthChosenRef = React.useRef(false);
  const setSelectedMonth = (month: string) => {
    monthChosenRef.current = true;
    setSelectedMonthState(month);
  };
  React.useEffect(() => {
    if (!monthChosenRef.current) {
      setSelectedMonthState(latestOrderMonth(orders, currentMonthStr));
    }
  }, [orders, currentMonthStr]);
  const [customStartDate, setCustomStartDate] = useState<string>(`${currentMonthStr}-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(todayStr);

  // Available Months for dropdown
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>([currentMonthStr, selectedMonth]);
    orders.forEach((o) => {
      if (o.tanggal && o.tanggal.length >= 7) {
        monthsSet.add(o.tanggal.substring(0, 7));
      }
    });
    return Array.from(monthsSet).sort().reverse();
  }, [orders, currentMonthStr, selectedMonth]);

  // Modals
  const [selectedReceiptOrder, setSelectedReceiptOrder] = useState<Order | null>(null);
  const [editModalOrder, setEditModalOrder] = useState<Order | null>(null);
  const [deleteModalOrder, setDeleteModalOrder] = useState<Order | null>(null);

  // Cancellation Modal
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [refundToCustomer, setRefundToCustomer] = useState<boolean>(true);
  const [refundAccountId, setRefundAccountId] = useState<string>('');
  const [refundAmount, setRefundAmount] = useState<number>(0);
  const [kembalikanBiaya, setKembalikanBiaya] = useState({ ongkir: true, admin: true });
  const cancelFees = useMemo(() => {
    if (!cancelModalOrder) return { ongkir: 0, admin: 0 };
    const fees = cancelledOrderFeeRefunds(cashMutations, cancelModalOrder.noOrder);
    const total = (entries: { jumlah: number }[]) => entries.reduce((sum, e) => sum + e.jumlah, 0);
    return { ongkir: total(fees.ongkir), admin: total(fees.admin) };
  }, [cancelModalOrder, cashMutations]);

  // Payment Modal
  const [paymentModalOrder, setPaymentModalOrder] = useState<Order | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<string>('');
  const [paymentAccountId, setPaymentAccountId] = useState<string>('');
  const [paymentNote, setPaymentNote] = useState<string>('');

  // Pagination state for ultra-smooth rendering
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 20;

  // Filtered & sorted orders (terbaru di atas)
  const filteredOrders = useMemo(() => {
    const today = new Date();

    return [...orders]
      .filter((o) => {
        // Query search
        const matchQuery =
          !searchQuery.trim() ||
          o.noOrder.toLowerCase().includes(searchQuery.toLowerCase()) ||
          o.customerNama.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (o.customerHp && o.customerHp.includes(searchQuery)) ||
          (o.customerKota && o.customerKota.toLowerCase().includes(searchQuery.toLowerCase())) ||
          (o.noResi && o.noResi.toLowerCase().includes(searchQuery.toLowerCase())) ||
          o.items.some((it) => it.namaProduk.toLowerCase().includes(searchQuery.toLowerCase()) || it.sku.toLowerCase().includes(searchQuery.toLowerCase()));

        // Channel, Payment & Status Order
        const matchChannel = selectedChannel === 'ALL' || o.channel === selectedChannel;
        const matchBayar = selectedStatusBayar === 'ALL' || o.statusBayar === selectedStatusBayar;
        const matchOrder = selectedStatusOrder === 'ALL' || o.statusOrder === selectedStatusOrder;

        // Period filter
        let matchPeriod = true;
        if (periodType === 'month') {
          matchPeriod = o.tanggal.startsWith(selectedMonth);
        } else if (periodType === 'custom') {
          if (customStartDate && o.tanggal < customStartDate) matchPeriod = false;
          if (customEndDate && o.tanggal > customEndDate) matchPeriod = false;
        } else if (periodType === 'today') {
          matchPeriod = o.tanggal === todayStr;
        } else if (periodType === '7days') {
          const orderDate = new Date(o.tanggal);
          const diffDays = (today.getTime() - orderDate.getTime()) / (1000 * 3600 * 24);
          matchPeriod = diffDays >= 0 && diffDays <= 7;
        } else if (periodType === '30days') {
          const orderDate = new Date(o.tanggal);
          const diffDays = (today.getTime() - orderDate.getTime()) / (1000 * 3600 * 24);
          matchPeriod = diffDays >= 0 && diffDays <= 30;
        }

        return matchQuery && matchChannel && matchBayar && matchOrder && matchPeriod;
      })
      .sort(orderSortComparator);
  }, [
    orders,
    searchQuery,
    selectedChannel,
    selectedStatusBayar,
    selectedStatusOrder,
    periodType,
    selectedMonth,
    customStartDate,
    customEndDate,
    todayStr,
  ]);

  // Auto reset page to 1 when orders list or filters change so latest orders are immediately visible
  React.useEffect(() => {
    setCurrentPage(1);
  }, [
    orders.length,
    searchQuery,
    selectedChannel,
    selectedStatusBayar,
    selectedStatusOrder,
    periodType,
    selectedMonth,
    customStartDate,
    customEndDate,
  ]);

  // Total pages and paginated slice for max performance
  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / pageSize));
  const paginatedOrders = useMemo(() => {
    const startIndex = (Math.min(currentPage, totalPages) - 1) * pageSize;
    return filteredOrders.slice(startIndex, startIndex + pageSize);
  }, [filteredOrders, currentPage, totalPages, pageSize]);

  // Aggregate Cross-Check Summary Stats for Filtered Data
  const summaryStats = useMemo(() => {
    let activeOrdersCount = 0;
    let totalPcs = 0;
    let totalOmzet = 0;
    let totalHpp = 0;
    let totalLabaKotor = 0;
    let totalPiutang = 0;

    filteredOrders.forEach((o) => {
      if (o.statusOrder !== 'batal') {
        activeOrdersCount++;
        totalPcs += o.items.reduce((acc, it) => acc + it.qty, 0);
        totalOmzet += o.totalTagihan;
        totalHpp += o.totalHpp;
        totalLabaKotor += o.labaKotor;
        totalPiutang += o.sisaPiutang;
      }
    });

    return {
      activeOrdersCount,
      totalOrders: filteredOrders.length,
      totalPcs,
      totalOmzet,
      totalHpp,
      totalLabaKotor,
      totalPiutang,
    };
  }, [filteredOrders]);

  const handleOpenPayment = (order: Order) => {
    setPaymentModalOrder(order);
    setPaymentAmount(order.sisaPiutang);
    setPaymentAccountId(defaultAccount?.id || '');
    setPaymentMethod('');
  };

  const handleConfirmPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalOrder || paymentAmount <= 0 || !paymentMethod) return;
    handleSalesPaymentSaved({
      orderId: paymentModalOrder.id,
      amount: paymentAmount,
      method: paymentMethod,
      accountId: paymentAccountId || undefined,
      note: paymentNote,
    });
    setPaymentModalOrder(null);
    setPaymentAmount(0);
    setPaymentAccountId('');
  };

  const handleOpenCancel = (order: Order) => {
    setCancelModalOrder(order);
    setCancelReason('');
    setRefundToCustomer(order.totalTerbayar > 0);
    setRefundAccountId(defaultAccount?.id || '');
    setRefundAmount(order.totalTerbayar);
    setKembalikanBiaya({ ongkir: true, admin: true });
  };

  const handleConfirmCancel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalOrder) return;
    if (isOwner) {
      // Refund boleh sebagian; sisanya ditahan dan dihitung sebagai pendapatan lain
      const refund = refundToCustomer ? Math.min(Math.max(0, refundAmount), cancelModalOrder.totalTerbayar) : 0;
      if (refund > 0) {
        handleSalesRefund({
          order: cancelModalOrder,
          refundAmount: refund,
          accountId: refundAccountId || undefined,
          alasan: cancelReason || 'Dibatalkan oleh Owner',
        });
      }
      requestCancelOrder(cancelModalOrder.id, cancelReason || 'Dibatalkan oleh Owner');
      approveCancelOrder(cancelModalOrder.id, cancelModalOrder.totalTerbayar - refund, kembalikanBiaya);
    } else {
      requestCancelOrder(cancelModalOrder.id, cancelReason || 'Pengajuan pembatalan oleh CS');
    }
    setCancelModalOrder(null);
  };

  const handleConfirmDelete = () => {
    if (!deleteModalOrder) return;
    deleteOrder(deleteModalOrder.id);
    setDeleteModalOrder(null);
  };

  const getChannelFilterBtnClass = (_chName: string, isSelected: boolean) =>
    isSelected ? 'segmented-pill-active font-semibold' : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900';

  const statusBadge = (ord: Order) => {
    const tone =
      ord.statusOrder === 'batal'
        ? 'bg-slate-100 text-slate-500 border-slate-200'
        : ord.statusOrder === 'menunggu_approval_batal'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-white text-slate-700 border-slate-300';
    const label =
      ord.statusOrder === 'selesai' ? 'Selesai' : ord.statusOrder === 'diproses' ? 'Diproses' : ord.statusOrder === 'menunggu_approval_batal' ? 'Minta batal' : 'Batal';
    return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap border ${tone}`}>{label}</span>;
  };

  const paymentText = (ord: Order) =>
    ord.statusBayar === 'lunas' ? (
      <span className="text-slate-600">Lunas</span>
    ) : (
      <span className="text-rose-700 font-semibold whitespace-nowrap">
        {ord.statusBayar === 'sebagian' ? 'DP · ' : ''}sisa Rp {ord.sisaPiutang.toLocaleString('id-ID')}
      </span>
    );

  /** Tombol aksi per order (dipakai di tabel desktop dan kartu HP). */
  const ACTION_BUTTON = 'w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer';
  const renderOrderActions = (ord: Order) => (
    <div className="flex items-center justify-end gap-1.5">
      {ord.sisaPiutang > 0 && ord.statusOrder !== 'batal' && (
        <button
          type="button"
          onClick={() => handleOpenPayment(ord)}
          className="inline-flex items-center justify-center px-2.5 h-8 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Bayar
        </button>
      )}
      <button type="button" onClick={() => setEditModalOrder(ord)} aria-label={`Ubah ${ord.noOrder}`} title="Ubah order" className={ACTION_BUTTON}>
        <Edit3 className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={() => setSelectedReceiptOrder(ord)} aria-label={`Nota ${ord.noOrder}`} title="Nota" className={ACTION_BUTTON}>
        <Receipt className="w-3.5 h-3.5" />
      </button>
      {ord.statusOrder !== 'batal' && ord.statusOrder !== 'menunggu_approval_batal' && (
        <button
          type="button"
          onClick={() => handleOpenCancel(ord)}
          aria-label={isOwner ? `Batalkan ${ord.noOrder}` : `Ajukan pembatalan ${ord.noOrder}`}
          title={isOwner ? 'Batalkan order (stok kembali, dana bisa dikembalikan)' : 'Ajukan pembatalan ke Owner'}
          className={ACTION_BUTTON}
        >
          <Ban className="w-3.5 h-3.5" />
        </button>
      )}
      {isOwner && ord.totalTerbayar === 0 && (
        <button
          type="button"
          onClick={() => setDeleteModalOrder(ord)}
          aria-label={`Hapus ${ord.noOrder}`}
          title="Hapus order (hanya untuk salah input yang belum dibayar)"
          className={`${ACTION_BUTTON} text-rose-700`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-600">{orders.length.toLocaleString('id-ID')} order tercatat dari semua channel.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCurrentView('import_export')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> Impor dari Excel
          </button>
          <button
            type="button"
            onClick={() => setQuickOrderModalOpen(true)}
            className="segmented-pill-active inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Order baru
          </button>
        </div>
      </div>

      {/* Pending Cancellations Banner for Owner */}
      {isOwner && orders.some((o) => o.statusOrder === 'menunggu_approval_batal') && (
        <div className="bg-rose-50/70 border border-rose-200/80 p-4 sm:p-5 rounded-3xl space-y-3">
          <div className="flex items-center gap-2 text-rose-800 text-xs font-bold uppercase tracking-wider">
            <AlertCircle className="w-4 h-4 text-rose-600" />
            <span>Permintaan Pembatalan Order Perlu Persetujuan Owner</span>
          </div>

          <div className="space-y-2">
            {orders
              .filter((o) => o.statusOrder === 'menunggu_approval_batal')
              .map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 bg-white rounded-2xl border border-rose-100 text-xs gap-3 shadow-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 font-mono">{ord.noOrder}</span>
                      <span className="text-slate-400">·</span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border bg-white text-slate-700 border-slate-300`}>
                        {ord.channel}
                      </span>
                      <span className="text-slate-700 font-semibold">{ord.customerNama}</span>
                    </div>
                    <div className="text-xs text-rose-700 mt-1">
                      Alasan: "{ord.cancellationReason || 'Tidak ada keterangan'}" (Diajukan oleh: {ord.cancellationRequestedBy || 'CS'})
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => {
                        if (ord.totalTerbayar > 0) {
                          handleSalesRefund({
                            order: ord,
                            refundAmount: ord.totalTerbayar,
                            alasan: ord.cancellationReason || 'Disetujui Owner',
                          });
                        }
                        approveCancelOrder(ord.id);
                      }}
                      className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs transition-colors cursor-pointer shadow-xs"
                    >
                      {ord.totalTerbayar > 0 ? 'Setujui Batal & Potong Refund Kas' : 'Setujui Batal (Kembalikan Stok)'}
                    </button>
                    <button
                      onClick={() => rejectCancelOrder(ord.id)}
                      className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl text-xs transition-colors cursor-pointer"
                    >
                      Tolak
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* FILTER PERIODE & PENCARIAN (MEMUDAHKAN KROSCEK REKONSILIASI) */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
        {/* Row 1: Periode / Bulan Buttons & Date Pickers */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-600" />
            <span className="text-xs font-bold text-slate-900">Periode</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Period Quick Select */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setPeriodType('all')}
                className={`px-3 py-1.5 text-xs rounded-full font-bold cursor-pointer transition-colors ${
                  periodType === 'all'
                    ? 'segmented-pill-active'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('month')}
                className={`px-3 py-1.5 text-xs rounded-full font-bold cursor-pointer transition-colors ${
                  periodType === 'month'
                    ? 'segmented-pill-active'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Per Bulan
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('custom')}
                className={`px-3 py-1.5 text-xs rounded-full font-bold cursor-pointer transition-colors ${
                  periodType === 'custom'
                    ? 'segmented-pill-active'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Rentang
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('today')}
                className={`px-3 py-1.5 text-xs rounded-full font-bold cursor-pointer transition-colors ${
                  periodType === 'today'
                    ? 'segmented-pill-active'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('7days')}
                className={`px-3 py-1.5 text-xs rounded-full font-bold cursor-pointer transition-colors ${
                  periodType === '7days'
                    ? 'segmented-pill-active'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                7 Hari
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('30days')}
                className={`px-3 py-1.5 text-xs rounded-full font-bold cursor-pointer transition-colors ${
                  periodType === '30days'
                    ? 'segmented-pill-active'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                30 Hari
              </button>
            </div>

            {/* Per Bulan selector */}
            {periodType === 'month' && (
              <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1 rounded-2xl border border-slate-200">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-white border border-slate-200 rounded-xl px-2.5 py-1 text-xs text-slate-800 cursor-pointer font-medium focus:border-slate-900"
                >
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {new Date(`${m}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
                    </option>
                  ))}
                </select>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-white border border-slate-200 rounded-xl px-2 py-0.5 text-xs text-slate-800 focus:border-slate-900"
                />
              </div>
            )}

            {/* Rentang Tanggal Custom Selector */}
            {periodType === 'custom' && (
              <div className="flex items-center gap-2 bg-slate-50 px-3 py-1 rounded-2xl border border-slate-200">
                <div className="flex items-center gap-1 text-xs text-slate-700">
                  <span className="text-xs text-slate-500 font-medium">Dari:</span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-xs text-slate-800 font-mono focus:border-slate-900"
                  />
                </div>
                <span className="text-slate-400 text-xs">-</span>
                <div className="flex items-center gap-1 text-xs text-slate-700">
                  <span className="text-xs text-slate-500 font-medium">Sampai:</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-xs text-slate-800 font-mono focus:border-slate-900"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Search Query & Dropdown Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {/* Search */}
          <div className="relative sm:col-span-1">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Cari No Order, Customer, HP, Resi, SKU..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 pl-9 pr-3 py-2 rounded-2xl text-xs text-slate-800 placeholder-slate-500 focus:outline-none focus:bg-white focus:border-slate-900 transition-colors"
            />
          </div>

          {/* Payment Status */}
          <div>
            <select
              value={selectedStatusBayar}
              onChange={(e) => setSelectedStatusBayar(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 px-3 py-2 rounded-2xl text-xs text-slate-700 font-medium focus:outline-none focus:bg-white focus:border-slate-900 cursor-pointer transition-colors"
            >
              <option value="ALL">Semua Status Bayar</option>
              <option value="lunas">Lunas</option>
              <option value="piutang">Piutang (Belum Lunas)</option>
              <option value="sebagian">Sebagian (DP)</option>
            </select>
          </div>

          {/* Order Status */}
          <div>
            <select
              value={selectedStatusOrder}
              onChange={(e) => setSelectedStatusOrder(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 px-3 py-2 rounded-2xl text-xs text-slate-700 font-medium focus:outline-none focus:bg-white focus:border-slate-900 cursor-pointer transition-colors"
            >
              <option value="ALL">Semua Status Order</option>
              <option value="selesai">Selesai</option>
              <option value="diproses">Diproses</option>
              <option value="menunggu_approval_batal">Menunggu Batal</option>
              <option value="batal">Batal</option>
            </select>
          </div>
        </div>

        {/* Filter channel: satu baris chip, dibuat dari daftar channel */}
        <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-slate-100" role="group" aria-label="Filter channel">
          <span className="text-xs text-slate-500 font-medium mr-1">Channel:</span>
          {[{ name: 'ALL', label: 'Semua' }, ...channels.map((channel) => ({ name: channel.name, label: channel.name }))].map(({ name, label }) => {
            const count = orders.filter((o) => o.statusOrder !== 'batal' && (name === 'ALL' || o.channel === name)).length;
            if (name !== 'ALL' && count === 0) {
              return null;
            }
            return (
              <button
                key={name}
                type="button"
                onClick={() => setSelectedChannel(name)}
                aria-pressed={selectedChannel === name}
                className={`px-3 py-1.5 text-xs rounded-xl cursor-pointer transition-all ${getChannelFilterBtnClass(name, selectedChannel === name)}`}
              >
                {label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* REKAPITULASI KROSCEK RINGKAS (Hasil Filter) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
        <div className="bg-white p-3 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Order</div>
          <div className="text-xl font-bold text-slate-900 font-mono mt-1">
            {summaryStats.activeOrdersCount} <span className="text-xs font-normal text-slate-500">order</span>
          </div>
          {summaryStats.totalOrders !== summaryStats.activeOrdersCount && (
            <div className="text-xs text-rose-600 font-medium mt-0.5">
              ({summaryStats.totalOrders - summaryStats.activeOrdersCount} order batal)
            </div>
          )}
        </div>

        <div className="bg-white p-3 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Terjual</div>
          <div className="text-xl font-bold text-slate-900 font-mono mt-1">
            {summaryStats.totalPcs.toLocaleString('id-ID')} <span className="text-xs font-normal text-slate-500">pcs</span>
          </div>
        </div>

        <div className="bg-white p-3 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Omzet</div>
          <div className="text-xl font-bold text-slate-900 font-mono mt-1">
            Rp {summaryStats.totalOmzet.toLocaleString('id-ID')}
          </div>
        </div>

        {isOwner && (
          <div className="bg-white p-3 rounded-2xl border border-slate-200">
            <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Laba Kotor</div>
            <div className="text-xl font-bold text-slate-900 font-mono mt-1">
              Rp {summaryStats.totalLabaKotor.toLocaleString('id-ID')}
            </div>
          </div>
        )}

        <div className="bg-white p-3 rounded-2xl border border-slate-200 col-span-2 sm:col-span-1">
          <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Belum dibayar</div>
          <div className={`text-xl font-bold font-mono mt-1 ${summaryStats.totalPiutang > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
            Rp {summaryStats.totalPiutang.toLocaleString('id-ID')}
          </div>
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {/* HP: daftar kartu */}
        <ul className="md:hidden divide-y divide-slate-100">
          {filteredOrders.length === 0 ? (
            <li className="py-12 text-center text-slate-400 text-xs">Tidak ada pesanan yang sesuai dengan filter pencarian.</li>
          ) : (
            paginatedOrders.map((ord) => (
              <li key={ord.id} className={`p-4 space-y-2 ${ord.statusOrder === 'batal' ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-sm text-slate-900">{ord.noOrder}</div>
                    <div className="text-xs text-slate-500">
                      {ord.tanggal} · {ord.channel}
                    </div>
                  </div>
                  <div className="text-right font-mono font-bold text-sm text-slate-900 whitespace-nowrap">
                    Rp {ord.totalTagihan.toLocaleString('id-ID')}
                  </div>
                </div>
                <div className="text-sm text-slate-800">
                  <span className="font-semibold">{ord.customerNama}</span>
                  <span className="text-slate-500"> · {ord.items.reduce((a, b) => a + b.qty, 0)} pcs</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs">
                    {statusBadge(ord)}
                    {paymentText(ord)}
                  </span>
                  {renderOrderActions(ord)}
                </div>
              </li>
            ))
          )}
        </ul>

        <div className="hidden md:block">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-xs tracking-wider">
              <tr>
                <th className="py-3 px-4">Order</th>
                <th className="py-3 px-3">Pelanggan</th>
                <th className="py-3 px-3">Barang</th>
                <th className="py-3 px-3 text-right">Total</th>
                {isOwner && <th className="py-3 px-3 text-right">Laba</th>}
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={isOwner ? 7 : 6} className="py-12 text-center text-slate-500 text-xs">
                    Tidak ada order yang cocok. Coba ganti periode atau filter.
                  </td>
                </tr>
              ) : (
                paginatedOrders.map((ord) => {
                  const totalItemsQty = ord.items.reduce((a, b) => a + b.qty, 0);
                  return (
                    <tr key={ord.id} className={`hover:bg-slate-50 align-top ${ord.statusOrder === 'batal' ? 'opacity-60' : ''}`}>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900 whitespace-nowrap">{ord.noOrder}</div>
                        <div className="text-xs text-slate-500 whitespace-nowrap">
                          {ord.tanggal} · {ord.channel}
                        </div>
                        {ord.noResi && <div className="text-xs text-slate-500 font-mono">Resi {ord.noResi}</div>}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 truncate max-w-[160px]">{ord.customerNama}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[160px]">{[ord.customerKota, ord.customerHp].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-900 whitespace-nowrap">{totalItemsQty} pcs</div>
                        <div className="text-xs text-slate-500 truncate max-w-[180px]" title={ord.items.map((i) => `${i.qty}x ${i.namaProduk}`).join(', ')}>
                          {ord.items.map((i) => `${i.qty}x ${i.namaProduk}`).join(', ')}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">Rp {ord.totalTagihan.toLocaleString('id-ID')}</div>
                        {ord.diskon > 0 && <div className="text-xs text-slate-500">diskon Rp {ord.diskon.toLocaleString('id-ID')}</div>}
                      </td>
                      {isOwner && (
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={`font-semibold ${ord.labaKotor < 0 ? 'text-rose-700' : 'text-slate-900'}`}>Rp {ord.labaKotor.toLocaleString('id-ID')}</div>
                          <div className="text-xs text-slate-500">HPP Rp {ord.totalHpp.toLocaleString('id-ID')}</div>
                        </td>
                      )}
                      <td className="py-3 px-3">
                        <div>{statusBadge(ord)}</div>
                        <div className="text-xs mt-1">{paymentText(ord)}</div>
                      </td>
                      <td className="py-3 px-4">{renderOrderActions(ord)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredOrders.length > pageSize && (
          <div className="px-5 py-3.5 bg-slate-50/70 border-t border-slate-200/80 flex items-center justify-between gap-2 text-xs text-slate-500">
            <div>
              Menampilkan <span className="font-semibold text-slate-900">{(currentPage - 1) * pageSize + 1}</span> - <span className="font-semibold text-slate-900">{Math.min(currentPage * pageSize, filteredOrders.length)}</span> dari <span className="font-semibold text-slate-900">{filteredOrders.length}</span> transaksi
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 cursor-pointer text-xs font-semibold shadow-2xs transition-colors"
              >
                &larr; Sebelumnya
              </button>
              <div className="px-2 font-mono text-slate-700 font-semibold text-xs">
                {currentPage} / {totalPages}
              </div>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 cursor-pointer text-xs font-semibold shadow-2xs transition-colors"
              >
                Selanjutnya &rarr;
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Payment Settlement Modal */}
      {paymentModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm bg-white border border-slate-200/90 rounded-3xl p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">
              Catat Pembayaran #{paymentModalOrder.noOrder}
            </h3>
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs space-y-1.5">
              <div className="text-slate-600 font-medium">Pelanggan: <strong className="text-slate-900">{paymentModalOrder.customerNama}</strong></div>
              <div className="text-slate-500">Total Tagihan: Rp {paymentModalOrder.totalTagihan.toLocaleString('id-ID')}</div>
              <div className="text-rose-600 font-bold font-mono">
                Sisa Piutang: Rp {paymentModalOrder.sisaPiutang.toLocaleString('id-ID')}
              </div>
            </div>

            <form onSubmit={handleConfirmPayment} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Nominal Dibayarkan (Rp)
                </label>
                <input
                  type="number"
                  min="1"
                  max={paymentModalOrder.sisaPiutang}
                  value={paymentAmount || ''}
                  onChange={(e) => setPaymentAmount(Number(e.target.value))}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-900 font-mono font-bold focus:bg-white focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Metode Pembayaran
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium focus:bg-white focus:border-slate-900 cursor-pointer"
                >
                  <option value="">Pilih metode…</option>
                  <option value="Transfer BCA">Transfer BCA</option>
                  <option value="Transfer Mandiri">Transfer Mandiri</option>
                  <option value="QRIS">QRIS</option>
                  <option value="Cash">Cash / Tunai</option>
                  <option value="COD">COD</option>
                  <option value="Marketplace Saldo">Marketplace Saldo</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Masuk ke Akun Kas & Bank
                </label>
                <select
                  value={paymentAccountId}
                  onChange={(e) => setPaymentAccountId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium focus:bg-white focus:border-slate-900 cursor-pointer"
                >
                  <option value="">-- Otomatis Sesuai Metode Pembayaran / Default --</option>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nama} ({a.tipe.toUpperCase()} - Saldo: Rp {a.saldo.toLocaleString('id-ID')})
                    </option>
                  ))}
                </select>
                <p className="text-xs text-emerald-700 mt-1 font-medium">
                  Saldo kas/bank otomatis bertambah saat pelunasan disimpan
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Catatan Pelunasan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Misal: Bukti transfer terlampir via WA"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:bg-white focus:border-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPaymentModalOrder(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs shadow-xs cursor-pointer transition-colors"
                >
                  Simpan Pembayaran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Order Modal */}
      {cancelModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm bg-white border border-rose-200 rounded-3xl p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600" />
              {isOwner ? 'Batalkan Order' : 'Ajukan Pembatalan Order'}
            </h3>
            <p className="text-xs text-slate-600">
              {isOwner
                ? `Order #${cancelModalOrder.noOrder} akan dibatalkan dan seluruh stok item akan otomatis dikembalikan ke Gudang Utama.`
                : `Pengajuan pembatalan #${cancelModalOrder.noOrder} akan dikirimkan ke Owner untuk disetujui.`}
            </p>

            <form onSubmit={handleConfirmCancel} className="space-y-3.5">
              {cancelModalOrder.totalTerbayar > 0 && isOwner && (
                <div className="p-3.5 bg-amber-50/80 border border-amber-200/80 rounded-2xl space-y-2 text-xs">
                  <label className="flex items-center gap-2 text-amber-900 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={refundToCustomer}
                      onChange={(e) => setRefundToCustomer(e.target.checked)}
                      className="rounded border-slate-300 text-amber-600 focus:ring-0"
                    />
                    <span>Kembalikan dana ke pembeli (sudah dibayar Rp {cancelModalOrder.totalTerbayar.toLocaleString('id-ID')})</span>
                  </label>
                  {refundToCustomer && (
                    <div>
                      <label htmlFor="refund-amount" className="block text-xs text-amber-800 font-medium mb-1">
                        Nominal dikembalikan (Rp):
                      </label>
                      <input
                        id="refund-amount"
                        type="number"
                        min={1}
                        max={cancelModalOrder.totalTerbayar}
                        required
                        value={refundAmount || ''}
                        onChange={(e) => setRefundAmount(Number(e.target.value) || 0)}
                        className="w-full bg-white border border-amber-200 rounded-xl p-2 mb-2 text-xs text-slate-800 font-mono font-semibold"
                      />
                      <label className="block text-xs text-amber-800 font-medium mb-1">
                        Pilih Akun Kas/Bank untuk Dipotong:
                      </label>
                      <select
                        value={refundAccountId}
                        onChange={(e) => setRefundAccountId(e.target.value)}
                        className="w-full bg-white border border-amber-200 rounded-xl p-2 text-xs text-slate-800 font-medium"
                      >
                        {cashAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.nama} (Saldo: Rp {a.saldo.toLocaleString('id-ID')})
                          </option>
                        ))}
                      </select>
                      <p className="text-xs text-amber-700 mt-1 font-medium">
                        Saldo akun ini dipotong Rp {Math.min(refundAmount, cancelModalOrder.totalTerbayar).toLocaleString('id-ID')}
                        {refundAmount < cancelModalOrder.totalTerbayar &&
                          `; sisa Rp ${(cancelModalOrder.totalTerbayar - Math.max(0, refundAmount)).toLocaleString('id-ID')} ditahan dan dicatat sebagai pendapatan lain`}
                      </p>
                    </div>
                  )}
                  {!refundToCustomer && (
                    <p className="text-xs text-amber-700 font-medium">
                      Dana Rp {cancelModalOrder.totalTerbayar.toLocaleString('id-ID')} tidak dikembalikan; dicatat sebagai pendapatan lain.
                    </p>
                  )}
                </div>
              )}

              {isOwner && (cancelFees.ongkir > 0 || cancelFees.admin > 0) && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 text-xs">
                  <p className="font-semibold text-slate-700">Biaya order ini yang dulu dipotong dari kas:</p>
                  {(['ongkir', 'admin'] as const)
                    .filter((key) => cancelFees[key] > 0)
                    .map((key) => (
                      <label key={key} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={kembalikanBiaya[key]}
                          onChange={(e) => setKembalikanBiaya((prev) => ({ ...prev, [key]: e.target.checked }))}
                          className="rounded border-slate-300 text-slate-900 focus:ring-0"
                        />
                        <span>
                          Kembalikan {key === 'ongkir' ? 'ongkir' : 'fee admin marketplace'} Rp {cancelFees[key].toLocaleString('id-ID')} ke kas
                        </span>
                      </label>
                    ))}
                  <p className="text-slate-500">
                    Biaya yang tidak dicentang dianggap hangus (misalnya paket sudah dikirim) dan dicatat sebagai beban lain.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Alasan Pembatalan *
                </label>
                <textarea
                  rows={2}
                  required
                  placeholder="Contoh: Customer membatalkan via Shopee / salah pilih ukuran..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:bg-white focus:border-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCancelModalOrder(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer transition-colors"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs shadow-xs cursor-pointer transition-colors"
                >
                  {isOwner ? 'Ya, Batalkan & Kembalikan Stok' : 'Kirim Pengajuan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Thermal Modal */}
      <ReceiptModal
        order={selectedReceiptOrder}
        onClose={() => setSelectedReceiptOrder(null)}
      />

      {/* Edit Order Modal (Koreksi Produk / Size / Harga / Customer / Tanggal) */}
      <EditOrderModal
        order={editModalOrder}
        isOpen={!!editModalOrder}
        onClose={() => setEditModalOrder(null)}
      />

      {/* Permanent Delete Confirmation Modal */}
      {deleteModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm bg-white border border-rose-200 rounded-3xl p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-600" />
              Hapus Order Permanen
            </h3>
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1">
              <div className="font-mono text-slate-900 font-bold">#{deleteModalOrder.noOrder}</div>
              <div className="text-slate-700">Customer: {deleteModalOrder.customerNama}</div>
              <div className="text-slate-500">Total: Rp {deleteModalOrder.totalTagihan.toLocaleString('id-ID')}</div>
            </div>
            <p className="text-xs text-rose-700 leading-relaxed">
              Order ini dan mutasi stoknya dihapus permanen, jadi stoknya kembali. Uang yang tercatat masuk/keluar kas untuk order ini ikut dibalik. Pakai hanya untuk salah input atau order ganda; order yang sudah dibayar dibatalkan lewat tombol Batalkan.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteModalOrder(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs shadow-xs cursor-pointer transition-colors"
              >
                Ya, Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
