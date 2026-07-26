import React from 'react';
import { CalculatorInputs } from '../types';
import { Calendar, Percent, CreditCard, ChevronDown, Landmark, HelpCircle } from 'lucide-react';

interface CalculatorInputsPanelProps {
  inputs: CalculatorInputs;
  onChange: (inputs: CalculatorInputs) => void;
}

export default function CalculatorInputsPanel({ inputs, onChange }: CalculatorInputsPanelProps) {
  const handleInputChange = (key: keyof CalculatorInputs, value: any) => {
    const updatedInputs = {
      ...inputs,
      [key]: value
    };

    // Eğer Peşin (Tek Çekim) fiyatı değiştiyse ve taksitli fiyat henüz girilmemişse veya
    // eski peşin fiyata eşitse, taksitli toplam fiyatı da aynı yapalım (vade farksız başlangıç olarak)
    if (key === 'cashPrice') {
      if (!inputs.installmentTotalPrice || inputs.installmentTotalPrice === inputs.cashPrice) {
        updatedInputs.installmentTotalPrice = value;
      }
    }

    onChange(updatedInputs);
  };

  // Hızlı Değer Seçenekleri
  const interestPresets = [35, 40, 45, 50, 55];

  // Günlük net faiz oranını dinamik göstermek için hesaplama
  // (Yıllık Brüt * (1 - Stopaj)) / 365
  const dailyNetRate = (inputs.interestRate * (1 - inputs.withholdingTax / 100)) / 365;

  return (
    <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl flex flex-col gap-6" id="calculator-inputs-card">
      <div className="border-b border-slate-800 pb-4">
        <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-indigo-400" />
          Hesaplama Parametreleri
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">
          Sigorta şirketinden aldığınız peşin ve taksitli teklifleri giriniz
        </p>
      </div>

      <div className="flex flex-col gap-5">
        
        {/* 1. Sigorta Peşin Fiyatı (Tek Çekim) ve Taksitli Toplam Fiyatı (Yan Yana) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          
          {/* Peşin Fiyatı */}
          <div className="flex flex-col gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-end gap-1 min-h-[36px]">
              Peşin Ödeme Tutarı (Tek Çekim)
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-medium text-sm">₺</span>
              <input
                type="number"
                value={inputs.cashPrice || ''}
                onChange={(e) => handleInputChange('cashPrice', Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-8 pr-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                placeholder="Örn: 15,000"
                id="cash-price-input"
              />
            </div>
          </div>
 
          {/* Taksitli Toplam Fiyatı */}
          <div className="flex flex-col gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-end gap-1 min-h-[36px]">
              Taksitli Toplam Tutar
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-medium text-sm">₺</span>
              <input
                type="number"
                value={inputs.installmentTotalPrice || ''}
                onChange={(e) => handleInputChange('installmentTotalPrice', Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-8 pr-4 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                placeholder="Örn: 15,750"
                id="installment-total-price-input"
              />
            </div>
            <p className="text-[10px] text-slate-500 mt-1 leading-snug">
              {inputs.installmentTotalPrice > inputs.cashPrice ? (
                <span className="text-rose-400 font-medium">
                  * Şirket taksit için {new Intl.NumberFormat('tr-TR').format(inputs.installmentTotalPrice - inputs.cashPrice)} ₺ vade farkı uyguluyor.
                </span>
              ) : inputs.installmentTotalPrice === inputs.cashPrice && inputs.cashPrice > 0 ? (
                <span className="text-emerald-400 font-medium">
                  * Vade farksız peşin fiyatına taksit imkanı sunuluyor.
                </span>
              ) : (
                <span>* Vade farkı varsa taksitli toplam tutarı yüksek giriniz.</span>
              )}
            </p>
          </div>
        </div>

        {/* 2. Kart Hesap Kesim Tarihi ve Taksit Adedi (Yan yana) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              Hesap Kesim Günü
            </label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <select
                value={inputs.statementDay}
                onChange={(e) => handleInputChange('statementDay', parseInt(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-9 pr-8 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none transition-all"
                id="statement-day-select"
              >
                {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                  <option key={day} value={day} className="bg-slate-900 text-slate-100">
                    Her ayın {day}. günü
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
            </div>
            <p className="text-[10px] text-slate-500">
              *Son ödeme tarihi bu günden 10 gün sonradır.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              Taksit Adedi
            </label>
            <div className="relative">
              <CreditCard className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <select
                value={inputs.installmentCount}
                onChange={(e) => handleInputChange('installmentCount', parseInt(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-9 pr-8 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none transition-all"
                id="installment-count-select"
              >
                {Array.from({ length: 11 }, (_, i) => i + 2).map((count) => (
                  <option key={count} value={count} className="bg-slate-900 text-slate-100">
                    {count} Taksit
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* 3. Faiz Oranı (Yıllık Brüt) */}
        <div className="flex flex-col gap-3 bg-slate-950/40 p-4 rounded-xl border border-slate-800">
          <div className="flex justify-between items-center">
            <label className="text-xs font-semibold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
              <Landmark className="w-4 h-4" />
              Yıllık Brüt Faiz Oranı (Bankada Görünen)
            </label>
            <span className="text-xs font-bold text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 rounded-lg">
              % {inputs.interestRate}
            </span>
          </div>
          
          <div className="flex items-center gap-4">
            <input
              type="range"
              min="10"
              max="70"
              step="0.5"
              value={inputs.interestRate}
              onChange={(e) => handleInputChange('interestRate', parseFloat(e.target.value))}
              className="w-full h-2 bg-slate-950 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              id="interest-rate-slider"
            />
            <input
              type="number"
              min="0"
              max="150"
              step="0.1"
              value={inputs.interestRate}
              onChange={(e) => handleInputChange('interestRate', Math.max(0, parseFloat(e.target.value) || 0))}
              className="w-20 bg-slate-950 border border-slate-800 rounded-xl py-1.5 px-2.5 text-xs font-semibold text-center text-slate-100 focus:outline-hidden focus:border-indigo-500"
            />
          </div>

          {/* Faiz Presetleri */}
          <div className="flex flex-wrap gap-1.5">
            {interestPresets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleInputChange('interestRate', preset)}
                className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all ${
                  inputs.interestRate === preset
                    ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30 font-semibold'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:bg-slate-800 hover:text-slate-100'
                }`}
              >
                % {preset}
              </button>
            ))}
          </div>

          {/* Günlük Net Faiz Bilgilendirme Kutusu */}
          <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400 flex flex-col gap-1 leading-relaxed">
            <div className="flex items-start gap-1">
              <HelpCircle className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-slate-300">💡 Nedir bu oran?</strong> Bankanız vadeli mevduat, gecelik faiz veya Para Piyasası Fonu (PPF) için yıllık bazda brüt bu oranı ilan eder (Örn: <strong className="text-indigo-300">%37</strong>).
              </span>
            </div>
            <p className="bg-slate-950/60 p-2 rounded-lg border border-slate-850 text-slate-300 font-mono mt-1 text-[10px]">
              Girdiğiniz <strong className="text-indigo-400">%Brüt {inputs.interestRate}</strong> faiz; %{inputs.withholdingTax} vergi kesintisinden sonra, her gün anaparanıza <strong className="text-emerald-400">Günlük Net %{dailyNetRate.toFixed(4)}</strong> net faiz kazancı olarak uygulanır ve her gün birikerek bileşik getiri sağlar.
            </p>
          </div>
        </div>

        {/* 4. Vergi / Stopaj Kesintisi */}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Mevduat Stopaj Kesintisi (%)
          </label>
          <div className="relative">
            <Percent className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <select
              value={inputs.withholdingTax}
              onChange={(e) => handleInputChange('withholdingTax', parseFloat(e.target.value))}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-9 pr-8 text-sm font-semibold text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none transition-all"
              id="tax-select"
            >
              <option value="17.5" className="bg-slate-900 text-slate-100">% 17,5 (Yeni Standart Mevduat / Güncel TR Üst Sınırı)</option>
              <option value="15.0" className="bg-slate-900 text-slate-100">% 15,0 (6 Aya Kadar Vadeli Hesaplar / Bazı Fonlar)</option>
              <option value="10.0" className="bg-slate-900 text-slate-100">% 10,0 (Ara Dönem Mevduat / PPF Kesintisi)</option>
              <option value="7.5" className="bg-slate-900 text-slate-100">% 7,5 (Eski Standart Vadeli Hesap / PPF)</option>
              <option value="5.0" className="bg-slate-900 text-slate-100">% 5,0 (Bazı Özel Yatırım Araçları)</option>
              <option value="0.0" className="bg-slate-900 text-slate-100">% 0,0 (Muaf / Net Getiri Girişi)</option>
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
          </div>
        </div>

        {/* 5. İşlem Tarihi */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Alışveriş / İşlem Tarihi
          </label>
          <input
            type="date"
            value={inputs.transactionDate}
            onChange={(e) => handleInputChange('transactionDate', e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2.5 px-3 text-xs font-medium text-slate-300 focus:outline-hidden focus:border-indigo-500"
            id="transaction-date-input"
          />
        </div>
      </div>
    </div>
  );
}
