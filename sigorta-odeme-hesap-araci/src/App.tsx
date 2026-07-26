import React, { useState, useMemo, useCallback } from 'react';
import { CalculatorInputs } from './types';
import { calculateInsuranceComparison } from './utils/calculator';
import { copyResultAsImage, exportResultAsPDF } from './utils/exportUtils';
import CalculatorInputsPanel from './components/CalculatorInputsPanel';
import ComparisonResults from './components/ComparisonResults';
import TimelineTable from './components/TimelineTable';
import { ShieldAlert, Calculator, Image, FileDown, Loader2 } from 'lucide-react';

type ExportState = 'idle' | 'loading' | 'success' | 'error';

export default function App() {
  const [inputs, setInputs] = useState<CalculatorInputs>({
    cashPrice: 15000,
    installmentTotalPrice: 15750,
    statementDay: 15,
    installmentCount: 6,
    interestRate: 45,
    withholdingTax: 17.5,
    transactionDate: new Date().toLocaleDateString('en-CA') // YYYY-MM-DD format
  });

  const [imgState, setImgState]  = useState<ExportState>('idle');
  const [pdfState, setPdfState]  = useState<ExportState>('idle');
  const [errorText, setErrorText] = useState<string>('');

  const result = useMemo(() => calculateInsuranceComparison(inputs), [inputs]);

  const handleCopyImage = useCallback(async () => {
    setImgState('loading');
    setErrorText('');
    await copyResultAsImage(
      'export-results-area',
      () => { 
        setImgState('success'); 
        setTimeout(() => setImgState('idle'), 2500); 
      },
      (err: any)  => { 
        setImgState('error');   
        setErrorText(err?.message || String(err));
        setTimeout(() => { setImgState('idle'); setErrorText(''); }, 6000); 
      }
    );
  }, []);

  const handleExportPDF = useCallback(async () => {
    setPdfState('loading');
    setErrorText('');
    await exportResultAsPDF(
      'export-results-area',
      () => { 
        setPdfState('success'); 
        setTimeout(() => setPdfState('idle'), 2500); 
      },
      (err: any)  => { 
        setPdfState('error');   
        setErrorText(err?.message || String(err));
        setTimeout(() => { setPdfState('idle'); setErrorText(''); }, 6000); 
      }
    );
  }, []);

  const imgLabel = imgState === 'loading' ? 'Yakalanıyor…'
    : imgState === 'success' ? '✓ Kopyalandı!'
    : imgState === 'error'   ? '✗ Hata'
    : 'Resim Olarak Kopyala';

  const pdfLabel = pdfState === 'loading' ? 'Hazırlanıyor…'
    : pdfState === 'success' ? '✓ PDF İndirildi!'
    : pdfState === 'error'   ? '✗ Hata'
    : 'PDF İndir';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans transition-colors duration-300">

      {/* 1. Üst Menü / Header */}
      <header className="bg-slate-950/80 border-b border-slate-800/80 sticky top-0 z-50 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
          {/* Sol: Logo + Başlık */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-md">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent flex items-center gap-2">
                Sigorta Ödeme Hesap Aracı
                <span className="hidden sm:inline-flex text-[10px] bg-indigo-500/10 text-indigo-300 font-semibold px-2 py-0.5 rounded-full border border-indigo-500/20">
                  Acente Plus Finansal Çözümler
                </span>
              </h1>
              <p className="text-[10px] sm:text-xs text-slate-400 font-medium uppercase tracking-widest">
                Vade Farkı ve Mevduat Getiri Karşılaştırması
              </p>
            </div>
          </div>

          {/* Sağ: Dışa Aktarma Butonları */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs bg-slate-900/50 px-3.5 py-1.5 rounded-full border border-slate-800 mr-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="text-slate-300 font-medium">Bileşik Getiri: Günlük</span>
            </div>

            {/* Resim Kopyala */}
            <button
              onClick={handleCopyImage}
              disabled={imgState === 'loading'}
              title="Sonuçları resim olarak panoya kopyala"
              className={[
                'flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-all disabled:opacity-50 disabled:cursor-not-allowed',
                imgState === 'success'
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : imgState === 'error'
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-indigo-600/20 hover:border-indigo-500/40 hover:text-indigo-300',
              ].join(' ')}
            >
              {imgState === 'loading' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Image className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{imgLabel}</span>
            </button>

            {/* PDF İndir */}
            <button
              onClick={handleExportPDF}
              disabled={pdfState === 'loading'}
              title="Sonuçları PDF olarak indir"
              className={[
                'flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-all disabled:opacity-50 disabled:cursor-not-allowed',
                pdfState === 'success'
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : pdfState === 'error'
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-rose-600/20 hover:border-rose-500/40 hover:text-rose-300',
              ].join(' ')}
            >
              {pdfState === 'loading' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{pdfLabel}</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. Ana İçerik Alanı */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-6">

        {/* Hata Mesajı Bölümü */}
        {errorText && (
          <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl p-3.5 flex flex-col gap-1 font-mono">
            <span className="font-bold uppercase tracking-wider">Hata Detayı:</span>
            <span>{errorText}</span>
          </div>
        )}

        {/* Giriş Bilgi Bannerı */}
        <div className="bg-slate-900/40 border border-slate-800/60 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="p-2.5 bg-indigo-500/10 rounded-xl text-indigo-400 shrink-0 border border-indigo-500/10">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-200">
                Paranızı Faizde İşleterek Kazançlı Çıkın!
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 max-w-2xl leading-relaxed">
                Sigorta poliçenizi satın alırken size sunulan taksitli ve peşin (tek çekim) alternatiflerini girin.
                Sistemimiz, ödemediğiniz her kuruşun günlük faiz hesabını yaparak hangi yöntemin net maliyetinizi daha çok düşüreceğini saniyeler içinde hesaplasın.
              </p>
            </div>
          </div>
        </div>

        {/* DIŞA AKTARMA ALANI — Müşteri */}
        <div id="export-results-area" className="flex flex-col gap-6 bg-slate-950 rounded-2xl p-4 border border-slate-900 shadow-2xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 flex flex-col gap-6">
              <CalculatorInputsPanel inputs={inputs} onChange={setInputs} />
            </div>
            <div className="lg:col-span-7 flex flex-col gap-6">
              <ComparisonResults result={result} />
            </div>
          </div>
          <div className="w-full">
            <TimelineTable result={result} />
          </div>
        </div>

      </main>

      {/* 3. Footer */}
      <footer className="bg-slate-950 border-t border-slate-900 py-6 text-center text-xs text-slate-500 mt-12">
        <div className="max-w-7xl mx-auto px-4">
          <p>© 2026 Acente Plus — Sigorta Ödeme Hesap Aracı. Tüm Hakları Saklıdır.</p>
          <p className="mt-1 text-[11px] opacity-75">
            Bu araç yalnızca bilgilendirme amaçlıdır. Faiz getirileri ve vergi kesintileri piyasa koşullarına göre değişkenlik gösterebilir.
          </p>
        </div>
      </footer>

    </div>
  );
}
