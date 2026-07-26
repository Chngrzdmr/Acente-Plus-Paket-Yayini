import React from 'react';
import { CalculationResult } from '../types';
import { CheckCircle2, AlertTriangle, TrendingUp, HelpCircle, ArrowRight, Calendar } from 'lucide-react';

interface ComparisonResultsProps {
  result: CalculationResult;
}

export default function ComparisonResults({ result }: ComparisonResultsProps) {
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(val);
  };

  const formatPercent = (val: number) => {
    return val.toFixed(2) + '%';
  };

  const {
    winner,
    difference,
    percentageGain,
    singleTotalPaid,
    singleTotalInterest,
    singleNetCost,
    singleDueDateStr,
    singleDaysToPayment,
    installmentTotalPaid,
    installmentTotalInterest,
    installmentNetCost,
    installmentSurchargeAmount,
    installmentDueDates
  } = result;

  // En uzun taksit ayını bulalım
  const totalDurationDays = installmentDueDates[installmentDueDates.length - 1]?.days || 0;

  return (
    <div className="flex flex-col gap-6" id="comparison-results-card">
      {/* 1. Özet Karar Kartı */}
      <div 
        className={`rounded-2xl p-6 transition-all relative overflow-hidden shadow-2xl ${
          winner === 'installment'
            ? 'bg-gradient-to-br from-indigo-600 via-indigo-600 to-indigo-700 text-white shadow-indigo-950/40'
            : winner === 'single'
            ? 'bg-gradient-to-br from-cyan-600 via-cyan-600 to-cyan-700 text-white shadow-cyan-950/40'
            : 'bg-slate-900 border border-slate-800 text-slate-100'
        }`}
      >
        {/* Dekoratif Arka Plan Işığı */}
        <div className="absolute right-0 top-0 w-64 h-64 bg-white/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="flex items-start gap-4 relative z-10">
          <div className="mt-1 p-2 bg-white/10 rounded-xl">
            {winner === 'installment' ? (
              <CheckCircle2 className="w-8 h-8 text-indigo-200" />
            ) : winner === 'single' ? (
              <TrendingUp className="w-8 h-8 text-cyan-200" />
            ) : (
              <HelpCircle className="w-8 h-8 text-slate-400" />
            )}
          </div>
          <div className="flex-1">
            <span className="text-[10px] font-bold tracking-widest uppercase opacity-75">
              Analiz Sonucu ve Tavsiye
            </span>
            <h2 className="text-xl font-bold tracking-tight mt-0.5">
              {winner === 'installment' ? (
                'Taksitli Ödemek Daha Mantıklı!'
              ) : winner === 'single' ? (
                'Tek Çekim Ödemek Daha Mantıklı!'
              ) : (
                'İki Seçenek de Eşit Derecede Mantıklı!'
              )}
            </h2>
            
            <p className="text-sm opacity-90 mt-2.5 leading-relaxed">
              {winner === 'installment' ? (
                `Taksitli ödemede günlük faizden kazanacağınız net getiri, ödediğiniz vade farkından daha fazladır. Bu nedenle taksitli ödemeyi seçip kalan paranızı nemalandırmak daha mantıklıdır. Net finansal avantajınız: `
              ) : winner === 'single' ? (
                `Taksitli ödeme için alınan vade farkı, paranın günlük faizde kazanacağı net getiriden daha yüksek olduğu için tek çekim (peşin) ödemek daha avantajlıdır. Net finansal avantajınız: `
              ) : (
                `Her iki ödeme yöntemi de faiz hesaplamaları düşüldüğünde birebir aynı net maliyete çıkıyor.`
              )}
              {winner !== 'equal' && (
                <span className="font-bold underline decoration-2 decoration-current">
                  {formatCurrency(difference)}
                </span>
              )}
            </p>

            {winner !== 'equal' && (
              <div className="flex flex-wrap items-center gap-3 mt-5">
                <div className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 flex items-baseline gap-1.5">
                  <span className="text-[11px] opacity-75 font-medium">Net Kar/Zarar Dengesi:</span>
                  <span className="text-lg font-extrabold text-white">
                    {winner === 'installment' ? '+' : '-'}{formatCurrency(difference)}
                  </span>
                </div>
                <div className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 flex items-baseline gap-1.5">
                  <span className="text-[11px] opacity-75 font-medium">Finansal Verimlilik Oranı:</span>
                  <span className="text-lg font-extrabold text-white">
                    {formatPercent(percentageGain)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Kartların Yan Yana Karşılaştırması */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        
        {/* TEK ÇEKİM SEÇENEĞİ */}
        <div 
          className={`rounded-2xl border p-5 flex flex-col justify-between transition-all ${
            winner === 'single'
              ? 'border-cyan-500/40 bg-slate-900 shadow-lg shadow-cyan-950/10'
              : 'border-slate-800 bg-slate-900/40'
          }`}
        >
          <div>
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
              <div>
                <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">Seçenek A</span>
                <h4 className="font-bold text-slate-100">Tek Çekim (Peşin)</h4>
              </div>
              {winner === 'single' && (
                <span className="text-[10px] font-bold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-2.5 py-1 rounded-full">
                  Daha Karlı Seçenek
                </span>
              )}
            </div>

            <div className="flex flex-col gap-2.5 text-sm">
              <div className="flex justify-between items-center text-slate-400">
                <span>Peşin Ödeme Tutarı:</span>
                <span className="font-semibold text-slate-200">{formatCurrency(singleTotalPaid)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-400">
                <span>Vade Farkı / Ek Maliyet:</span>
                <span className="font-semibold text-slate-500">₺ 0,00</span>
              </div>
              <div className="flex justify-between items-center text-slate-400">
                <span>Simülasyon Süresince Faiz Getirisi:</span>
                <span className="font-bold text-slate-500">₺ 0,00</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed mt-2 bg-slate-950/50 p-2.5 rounded-lg border border-slate-850/60">
                💡 <span className="text-slate-400 font-semibold">Neden Getiri Yok?</span> İlk kart ödeme gününe kadar nakit para sizde kalır ancak sanal limit kullanıldığı için ek faiz kazancı hesaplanmaz. İlk ödeme gününde peşin tutarın tamamı ödendiği için sonrasında faizde değerlendirilecek para kalmaz.
              </p>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-800 pt-4">
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">Net Finansal Maliyet:</span>
              <span className="text-xl font-extrabold text-slate-100">
                {formatCurrency(singleNetCost)}
              </span>
            </div>
          </div>
        </div>

        {/* TAKSİTLI ÖDEME SEÇENEĞİ */}
        <div 
          className={`rounded-2xl border p-5 flex flex-col justify-between transition-all ${
            winner === 'installment'
              ? 'border-indigo-500/40 bg-slate-900 shadow-lg shadow-indigo-950/10'
              : 'border-slate-800 bg-slate-900/40'
          }`}
        >
          <div>
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
              <div>
                <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">Seçenek B</span>
                <h4 className="font-bold text-slate-100">{result.inputs.installmentCount} Taksitli Ödeme</h4>
              </div>
              {winner === 'installment' && (
                <span className="text-[10px] font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 px-2.5 py-1 rounded-full">
                  Daha Karlı Seçenek
                </span>
              )}
            </div>

            <div className="flex flex-col gap-2.5 text-sm">
              <div className="flex justify-between items-center text-slate-400">
                <span>Taksitli Toplam Tutar:</span>
                <span className="font-semibold text-slate-200">{formatCurrency(installmentTotalPaid)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-400">
                <span>Katlanılan Vade Farkı (A):</span>
                <span className={`font-semibold ${installmentSurchargeAmount > 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                  +{formatCurrency(installmentSurchargeAmount)}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-400">
                <span>Toplam Kazanılan Faiz Getirisi (B):</span>
                <span className="font-bold text-emerald-400">+{formatCurrency(installmentTotalInterest)}</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed mt-2 bg-slate-950/50 p-2.5 rounded-lg border border-slate-850/60">
                💡 <span className="text-slate-400 font-semibold">Taksitli Faiz Kazanımı:</span> İlk ödeme günü sadece 1. taksit ödenir, kalan tutar günlük olarak faizde değerlenmeye devam eder. Her ay taksitler ödendikçe bakiye eksilerek son taksite kadar nemalanır.
              </p>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-800 pt-4">
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">Net Finansal Maliyet:</span>
              <span className="text-xl font-extrabold text-slate-100">
                {formatCurrency(installmentNetCost)}
              </span>
            </div>
          </div>
        </div>

      </div>

      {/* 3. Ödeme Vadesi / Planı Özet Barı */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-400">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-slate-950 rounded-lg border border-slate-850">
            <Calendar className="w-4 h-4 text-slate-300" />
          </div>
          <div>
            <p className="font-semibold text-slate-300">Ödeme Dönemi</p>
            <p className="mt-0.5 text-[11px]">Toplam Ödeme Süresi: <span className="font-mono text-indigo-400 font-bold">{totalDurationDays} Gün</span></p>
          </div>
        </div>
        <div className="flex items-center gap-2 font-medium text-slate-300 bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-850">
          <span>{installmentDueDates[0]?.dateStr} (1. Taksit)</span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
          <span>{installmentDueDates[installmentDueDates.length - 1]?.dateStr} (Son Taksit)</span>
        </div>
      </div>
    </div>
  );
}
