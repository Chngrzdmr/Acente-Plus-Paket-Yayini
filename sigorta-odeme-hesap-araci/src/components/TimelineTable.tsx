import React from 'react';
import { CalculationResult } from '../types';
import { CalendarDays, AlertCircle, TrendingUp } from 'lucide-react';

interface TimelineTableProps {
  result: CalculationResult;
}

export default function TimelineTable({ result }: TimelineTableProps) {
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(val);
  };

  const { installmentDueDates, timeline } = result;

  // Taksit bazlı özetleri direkt hesaplanmış verilerimizden alıyoruz
  const installmentsReport = installmentDueDates.map((item) => {
    return {
      index: item.index,
      dueDateStr: item.dateStr,
      days: item.days,
      amount: item.amount,
      balanceBeforePayment: item.balanceBeforePayment,
      balanceAfterPayment: item.balanceAfterPayment,
      periodInterest: item.periodInterest,
      cumulativeInterest: item.cumulativeInterest,
    };
  });

  // Toplam taksitli ödeme ve toplam faiz
  const totalInstallmentPaid = result.installmentTotalPaid;
  const totalInstallmentInterest = result.installmentTotalInterest;

  return (
    <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl flex flex-col gap-6" id="timeline-table-card">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h3 className="text-lg font-bold text-slate-100 flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-indigo-400" />
            Aylık Taksit Ödeme Planı Özeti
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Ödeme günlerindeki bakiye durumları ve taksitler düştükçe elde kalan paranın getirdiği net faiz kazançları
          </p>
        </div>
        
        <div className="text-xs text-emerald-400 font-semibold bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-xl flex items-center gap-1.5 self-start sm:self-auto shadow-sm">
          <TrendingUp className="w-4 h-4" />
          Toplam Net Faiz Kazancı: {formatCurrency(totalInstallmentInterest)}
        </div>
      </div>

      <div className="flex flex-col gap-6">
        
        {/* TAKSİTLİ ÖDEME PLANI TABLOSU */}
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800">
                  <th className="py-3 px-4">Taksit</th>
                  <th className="py-3 px-4">Ödeme Tarihi</th>
                  <th className="py-3 px-4">Kalan Süre</th>
                  <th className="py-3 px-4 text-right">Taksit Tutarı</th>
                  <th className="py-3 px-4 text-right">Ödeme Öncesi Kasa</th>
                  <th className="py-3 px-4 text-right text-emerald-400">Bu Dönemde Kazanılan Faiz</th>
                  <th className="py-3 px-4 text-right">Toplam Biriken Faiz</th>
                  <th className="py-3 px-4 text-right font-bold text-indigo-300">Ödeme Sonrası Kalan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 font-medium text-slate-300">
                {installmentsReport.map((row) => (
                  <tr key={row.index} className="hover:bg-slate-950/40 transition-colors">
                    <td className="py-3.5 px-4 font-bold text-slate-200">{row.index}. Taksit</td>
                    <td className="py-3.5 px-4 font-semibold">{row.dueDateStr}</td>
                    <td className="py-3.5 px-4 text-slate-500">{row.days === 0 ? "Bugün (İlk Ödeme)" : `${row.days} Gün Sonra`}</td>
                    <td className="py-3.5 px-4 text-right font-bold text-rose-400">-{formatCurrency(row.amount)}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-400">{formatCurrency(row.balanceBeforePayment)}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-emerald-400 font-semibold">
                      {row.periodInterest > 0 ? `+${formatCurrency(row.periodInterest)}` : '₺ 0,00'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-indigo-400">
                      {row.cumulativeInterest > 0 ? `+${formatCurrency(row.cumulativeInterest)}` : '₺ 0,00'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-100 bg-slate-950/20">{formatCurrency(row.balanceAfterPayment)}</td>
                  </tr>
                ))}
              </tbody>
              {/* Toplam Satırı (FOOTER) */}
              <tfoot>
                <tr className="bg-slate-950/80 text-slate-200 border-t-2 border-slate-800 font-bold">
                  <td className="py-3.5 px-4" colSpan={3}>TOPLAM / ÖZET</td>
                  <td className="py-3.5 px-4 text-right text-rose-400">{formatCurrency(totalInstallmentPaid)}</td>
                  <td className="py-3.5 px-4 text-right text-slate-500 font-normal">-</td>
                  <td className="py-3.5 px-4 text-right text-emerald-400 font-extrabold" colSpan={2}>
                    +{formatCurrency(totalInstallmentInterest)} <span className="text-[10px] text-slate-400 font-normal">(Toplam Net Getiri)</span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-indigo-300 bg-slate-950">{formatCurrency(timeline[timeline.length - 1].installmentBalance)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Uyarı ve Bilgilendirme */}
        <div className="flex items-start gap-2.5 p-4 bg-slate-950 border border-slate-850 text-slate-300 rounded-xl text-xs leading-relaxed">
          <AlertCircle className="w-4.5 h-4.5 text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-indigo-300">Finansal Not & Simülasyon Kuralı: </span>
            Hesaplama yapılırken, başlangıçta kasada Peşin Ödeme Tutarı (Tek Çekim Fiyatı) kadar nakit para olduğu varsayılmıştır. 
            İlk kart ödeme tarihine kadar hiçbir faiz kazancı hesaplanmaz çünkü kredi kartı limiti sanal bir paradır. İlk ödeme gününde (Day 0) sadece 1. taksit ödenir, kalan tutar günlük olarak faizde değerlenmeye devam eder. Her ay taksitler ödendikçe bakiye eksilerek son taksite kadar nemalanır. 
            Böylece taksitlendirme ile kazanılan toplam faiz getirisi, katlanılan vade farkı ile adil ve net bir şekilde karşılaştırılır.
          </div>
        </div>

      </div>
    </div>
  );
}
