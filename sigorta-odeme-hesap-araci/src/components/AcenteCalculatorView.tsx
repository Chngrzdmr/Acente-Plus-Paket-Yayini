import React, { useState, useMemo, useEffect } from 'react';
import { AcenteCalculatorInputs, AcenteCalculationResult } from '../types';
import { calculateAcenteInsurance } from '../utils/calculator';
import { Calendar, Percent, CreditCard, ChevronDown, Landmark, Sparkles, AlertCircle, ArrowRight, HelpCircle, CheckCircle2, TrendingUp } from 'lucide-react';

export default function AcenteCalculatorView() {
  const [inputs, setInputs] = useState<AcenteCalculatorInputs>({
    policyPrice: 15000,
    collectedAmount: 15000,
    collectionDate: new Date().toLocaleDateString('en-CA'),
    statementDay: 15,
    paymentMethod: 'installment',
    installmentCount: 6,
    interestRate: 45,
    withholdingTax: 17.5,
    transactionDate: new Date().toLocaleDateString('en-CA')
  });

  const [isManualCollected, setIsManualCollected] = useState(false);

  // Poliçe ücreti değiştikçe, eğer manuel değiştirilmediyse Alınan Ücreti eşitle
  const handlePolicyPriceChange = (val: number) => {
    setInputs(prev => {
      const next = { ...prev, policyPrice: val };
      if (!isManualCollected) {
        next.collectedAmount = val;
      }
      return next;
    });
  };

  const handleCollectedAmountChange = (val: number) => {
    setIsManualCollected(true);
    setInputs(prev => ({ ...prev, collectedAmount: val }));
  };

  const handleInputChange = (key: keyof AcenteCalculatorInputs, val: any) => {
    setInputs(prev => ({ ...prev, [key]: val }));
  };

  // Sonuçları hesapla
  const result = useMemo(() => {
    return calculateAcenteInsurance(inputs);
  }, [inputs]);

  // Süper Tahmin Hesaplama (Kazancı sıfırlayan / başa baş tahsilat tutarı)
  const handleSuperPredict = () => {
    // r = günlük net faiz oranı
    const r = (inputs.interestRate * (1 - inputs.withholdingTax / 100)) / 365 / 100;
    
    // Taksit/Ödeme detaylarını alıp bugüne indirgeyelim
    const paymentCount = inputs.paymentMethod === 'single' ? 1 : inputs.installmentCount;
    const paymentAmount = inputs.policyPrice / paymentCount;
    
    const txDate = new Date(inputs.transactionDate);
    // İlk hesap kesim ve son ödeme tarihi
    const temp = new Date(txDate.getFullYear(), txDate.getMonth(), inputs.statementDay);
    let firstStatementDate = temp;
    if (temp.getTime() <= txDate.getTime()) {
      firstStatementDate = new Date(txDate.getFullYear(), txDate.getMonth() + 1, inputs.statementDay);
    }
    
    let totalDiscounted = 0;
    const collDate = new Date(inputs.collectionDate);

    for (let i = 0; i < paymentCount; i++) {
      const targetMonth = firstStatementDate.getMonth() + i;
      let statDate = new Date(firstStatementDate.getFullYear(), targetMonth, inputs.statementDay);
      if (statDate.getMonth() !== targetMonth % 12) {
        statDate = new Date(firstStatementDate.getFullYear(), targetMonth + 1, 0);
      }
      const dueDate = new Date(statDate);
      dueDate.setDate(dueDate.getDate() + 10);
      
      // Tahsilat tarihi ile ödeme tarihi arasındaki gün farkı
      const diffTime = dueDate.getTime() - collDate.getTime();
      const days = Math.max(0, Math.round(diffTime / (1000 * 60 * 60 * 24)));
      
      // İndirgenmiş ödeme tutarı = Ödeme / (1 + r)^gün
      totalDiscounted += paymentAmount / Math.pow(1 + r, days);
    }

    const roundedTarget = Math.round(totalDiscounted * 100) / 100;
    handleCollectedAmountChange(roundedTarget);
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(val);
  };

  // Tarih hızlı seçimleri (Tahsilat Tarihi için)
  const setCollectionDaysAhead = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const dateStr = d.toISOString().split('T')[0];
    handleInputChange('collectionDate', dateStr);
  };

  return (
    <div id="export-results-area" className="flex flex-col gap-6 bg-slate-950 rounded-2xl p-4 border border-slate-900 shadow-2xl">
      
      {/* İki Kolonlu Grid Düzeni */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* SOL KOLON: GİRDİLER */}
        <div className="lg:col-span-5 flex flex-col gap-6 bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl" id="calculator-inputs-card">
          <div className="border-b border-slate-800 pb-4">
            <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-indigo-400" />
              Acente Finans Parametreleri
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Acente kart ödemeleri ve müşteri tahsilat parametreleri
            </p>
          </div>

          <div className="flex flex-col gap-5">
            {/* 1. Poliçe Fiyatı ve Alınan Ücret */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-end gap-1 min-h-[36px]">
                  Sigorta Poliçe Ücreti (Şirkete Ödenecek)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-medium text-sm">₺</span>
                  <input
                    type="number"
                    value={inputs.policyPrice || ''}
                    onChange={(e) => handlePolicyPriceChange(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-8 pr-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                    placeholder="Örn: 15,000"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-end gap-1 min-h-[36px]">
                  Müşteriden Alınan Ücret
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-medium text-sm">₺</span>
                  <input
                    type="number"
                    value={inputs.collectedAmount || ''}
                    onChange={(e) => handleCollectedAmountChange(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-8 pr-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                    placeholder="Örn: 15,000"
                  />
                </div>
              </div>
            </div>

            {/* Süper Tahmin Butonu */}
            <button
              onClick={handleSuperPredict}
              className="flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition-all shadow-md active:scale-98"
            >
              <Sparkles className="w-4 h-4 text-indigo-200 animate-pulse" />
              Süper Tahmin (Kazancı Sıfırla & Müşteriye İndir)
            </button>

            {/* 2. Tahsilat Tarihi ve Hızlı Seçimler */}
            <div className="flex flex-col gap-2 bg-slate-950/40 p-4 rounded-xl border border-slate-850">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-indigo-400" />
                Müşteriden Tahsilat Tarihi
              </label>
              <input
                type="date"
                value={inputs.collectionDate}
                onChange={(e) => handleInputChange('collectionDate', e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                <button onClick={() => setCollectionDaysAhead(0)} className="text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold px-2 py-1 rounded-md border border-slate-700 transition-all">Bugün</button>
                <button onClick={() => setCollectionDaysAhead(7)} className="text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold px-2 py-1 rounded-md border border-slate-700 transition-all">1 Hafta Sonra</button>
                <button onClick={() => setCollectionDaysAhead(15)} className="text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold px-2 py-1 rounded-md border border-slate-700 transition-all">15 Gün Sonra</button>
                <button onClick={() => setCollectionDaysAhead(30)} className="text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold px-2 py-1 rounded-md border border-slate-700 transition-all">1 Ay Sonra</button>
              </div>
            </div>

            {/* 3. Ödeme Yöntemi ve Taksit Adedi */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  Acente Kart Ödeme Yöntemi
                </label>
                <div className="relative">
                  <select
                    value={inputs.paymentMethod}
                    onChange={(e) => handleInputChange('paymentMethod', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                  >
                    <option value="installment">Taksitli Ödeme</option>
                    <option value="single">Tek Çekim (Peşin)</option>
                  </select>
                </div>
              </div>

              {inputs.paymentMethod === 'installment' && (
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    Taksit Adedi
                  </label>
                  <div className="relative">
                    <select
                      value={inputs.installmentCount}
                      onChange={(e) => handleInputChange('installmentCount', parseInt(e.target.value))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                    >
                      {Array.from({ length: 11 }, (_, i) => i + 2).map((count) => (
                        <option key={count} value={count}>{count} Taksit</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* 4. Hesap Kesim Günü */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                Acente Kart Hesap Kesim Günü
              </label>
              <div className="relative">
                <select
                  value={inputs.statementDay}
                  onChange={(e) => handleInputChange('statementDay', parseInt(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                    <option key={day} value={day}>Her ayın {day}. günü</option>
                  ))}
                </select>
              </div>
            </div>

            {/* 5. Faiz Parametreleri */}
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">Yıllık Faiz Oranı (%)</label>
                <input
                  type="number"
                  value={inputs.interestRate}
                  onChange={(e) => handleInputChange('interestRate', parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-sm font-semibold text-slate-100 focus:outline-hidden"
                />
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">Stopaj Kesintisi (%)</label>
                <input
                  type="number"
                  value={inputs.withholdingTax}
                  onChange={(e) => handleInputChange('withholdingTax', parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-sm font-semibold text-slate-100 focus:outline-hidden"
                />
              </div>
            </div>

          </div>
        </div>

        {/* SAĞ KOLON: SONUÇLAR VE TAVSİYE */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="bg-gradient-to-br from-indigo-650 via-indigo-600 to-indigo-750 rounded-2xl p-6 text-white shadow-2xl relative overflow-hidden">
            <div className="absolute right-0 top-0 w-64 h-64 bg-white/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>
            
            <div className="flex items-start gap-4 relative z-10">
              <div className="mt-1 p-2 bg-white/10 rounded-xl">
                <CheckCircle2 className="w-8 h-8 text-indigo-200" />
              </div>
              <div className="flex-1">
                <span className="text-[10px] font-bold tracking-widest uppercase opacity-75">
                  Acente Net Finansal Durumu
                </span>
                <h2 className="text-xl font-bold tracking-tight mt-0.5">
                  Acente Net Faiz Kazancı
                </h2>
                <p className="text-sm opacity-90 mt-2.5 leading-relaxed">
                  Müşteriden alınan ücretin günlük faiz hesabında değerlendirilmesi sonucunda acentenin elde edeceği toplam net faiz getirisidir.
                </p>

                <div className="flex flex-wrap items-center gap-3 mt-5">
                  <div className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 flex items-baseline gap-1.5">
                    <span className="text-[11px] opacity-75 font-medium">Toplam Faiz Kazancı:</span>
                    <span className="text-lg font-extrabold text-white">
                      +{formatCurrency(result.totalInterestEarned)}
                    </span>
                  </div>
                  <div className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 flex items-baseline gap-1.5">
                    <span className="text-[11px] opacity-75 font-medium">Acente Net Durumu:</span>
                    <span className={`text-lg font-extrabold ${result.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {result.netProfit >= 0 ? '+' : ''}{formatCurrency(result.netProfit)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Kartların Yan Yana Karşılaştırması */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">Tahsilat Bilgisi</span>
                <h4 className="font-bold text-slate-100 mt-0.5 mb-3">Müşteriden Alınan</h4>
                <div className="flex flex-col gap-2 text-sm text-slate-400">
                  <div className="flex justify-between">
                    <span>Tahsilat Tutarı:</span>
                    <span className="font-semibold text-slate-200">{formatCurrency(result.totalCollected)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tahsilat Tarihi:</span>
                    <span className="font-semibold text-slate-200">{result.inputs.collectionDate}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">Ödeme Bilgisi</span>
                <h4 className="font-bold text-slate-100 mt-0.5 mb-3">Şirkete Ödenecek</h4>
                <div className="flex flex-col gap-2 text-sm text-slate-400">
                  <div className="flex justify-between">
                    <span>Poliçe Ücreti:</span>
                    <span className="font-semibold text-slate-200">{formatCurrency(result.totalPaid)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Ödeme Tipi:</span>
                    <span className="font-semibold text-slate-200">
                      {result.inputs.paymentMethod === 'installment' ? `${result.inputs.installmentCount} Taksitli` : 'Tek Çekim'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* AYLIK TAKSİT TABLOSU */}
      <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl flex flex-col gap-4 mt-2">
        <div>
          <h3 className="text-lg font-bold text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-indigo-400" />
            Ödeme Planı ve Bakiye Simülasyonu
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Acentenin kart ödeme günlerine göre kasadaki paranın durumunu gösteren simülasyon tablosu
          </p>
        </div>

        <div className="overflow-x-auto border border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800">
                <th className="py-3 px-4">Ödeme Sırası</th>
                <th className="py-3 px-4">Ödeme Tarihi</th>
                <th className="py-3 px-4">Tahsilattan Geçen Süre</th>
                <th className="py-3 px-4 text-right">Ödeme Tutarı</th>
                <th className="py-3 px-4 text-right">Ödeme Öncesi Kasa</th>
                <th className="py-3 px-4 text-right text-emerald-400">Bu Dönemde Kazanılan Faiz</th>
                <th className="py-3 px-4 text-right">Toplam Biriken Faiz</th>
                <th className="py-3 px-4 text-right font-bold text-indigo-300">Ödeme Sonrası Kalan Kasa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 font-medium text-slate-300">
              {result.dueDates.map((row) => (
                <tr key={row.index} className="hover:bg-slate-950/40 transition-colors">
                  <td className="py-3.5 px-4 font-bold text-slate-200">{row.index}. Ödeme</td>
                  <td className="py-3.5 px-4 font-semibold">{row.dateStr}</td>
                  <td className="py-3.5 px-4 text-slate-500">{row.days <= 0 ? "Tahsilattan Önce / Aynı Gün" : `${row.days} Gün Sonra`}</td>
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
            <tfoot>
              <tr className="bg-slate-950/80 text-slate-200 border-t-2 border-slate-800 font-bold">
                <td className="py-3.5 px-4" colSpan={3}>TOPLAM / ÖZET</td>
                <td className="py-3.5 px-4 text-right text-rose-400">{formatCurrency(result.totalPaid)}</td>
                <td className="py-3.5 px-4 text-right text-slate-500 font-normal">-</td>
                <td className="py-3.5 px-4 text-right text-emerald-400 font-extrabold" colSpan={2}>
                  +{formatCurrency(result.totalInterestEarned)} <span className="text-[10px] text-slate-400 font-normal">(Toplam Net Getiri)</span>
                </td>
                <td className="py-3.5 px-4 text-right font-mono text-indigo-300 bg-slate-950">
                  {formatCurrency(result.timeline[result.timeline.length - 1]?.balance || 0)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="flex items-start gap-2.5 p-4 bg-slate-950 border border-slate-850 text-slate-300 rounded-xl text-xs leading-relaxed">
          <AlertCircle className="w-4.5 h-4.5 text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-indigo-300">Acente Kazanç Analiz Mantığı: </span>
            Acentenin müşteriden nakit (veya peşin) tahsilat yaptığı tarih ile sigorta şirketine kendi kartıyla yapacağı ödemelerin tarihleri karşılaştırılır. 
            Müşteriden alınan para tahsilat tarihinden itibaren günlük bileşik faizde nemalanmaya başlar. Acentenin kart ödeme günleri geldikçe ilgili taksit tutarları kasadan ödenir ve kalan bakiye faiz getirmeye devam eder. 
            Bu sayede acentenin parayı faizde işleterek elde edeceği net ek getiri ve nihai kar durumu adilce hesaplanır.
          </div>
        </div>
      </div>

    </div>
  );
}
