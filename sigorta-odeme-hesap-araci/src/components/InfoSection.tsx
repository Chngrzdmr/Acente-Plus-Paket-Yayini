import React from 'react';
import { Lightbulb, HelpCircle, PiggyBank, Target } from 'lucide-react';

export default function InfoSection() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6" id="info-section-grid">
      
      {/* Kart 1: Hesap Kesim Tarihi Tüyosu */}
      <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl flex flex-col gap-4">
        <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
          <div className="p-1.5 bg-amber-500/10 rounded-lg border border-amber-500/10">
            <Target className="w-4 h-4 text-amber-400" />
          </div>
          Kredi Kartı Hesap Kesim Tarihi "Tüyosu"
        </h4>
        <div className="text-xs text-slate-400 flex flex-col gap-2 leading-relaxed">
          <p>
            Kredi kartıyla yapılan harcamaların ödeme takvimi, harcamanın yapıldığı gün ile kredi kartının 
            <strong className="text-slate-200"> Hesap Kesim Tarihi</strong> arasındaki ilişkiye doğrudan bağlıdır.
          </p>
          <p className="bg-slate-950 p-2.5 rounded-lg border border-slate-850 text-slate-300">
            <strong className="text-amber-400">💡 Altın Kural:</strong> Harcamayı, kredi kartınızın hesap kesim tarihinden 
            <span className="text-indigo-400 font-bold"> 1 veya 2 gün sonra</span> yaparsanız, 
            o harcamanın ilk taksiti veya tek çekim tutarı bir sonraki ayın ekstresine yansır. Bu sayede ilk ödemeyi yapana kadar 
            yaklaşık <span className="font-bold text-slate-200">40-45 gün</span> boyunca paranızı 100% faizde 
            işletmeye devam edebilirsiniz.
          </p>
          <p>
            Hesaplama panelindeki <strong className="text-slate-200">Hesap Kesim Günü</strong> değerini değiştirerek, ödeme tarihlerinizi ve 
            faiz kazancınızı nasıl etkilediğini canlı olarak gözlemleyebilirsiniz!
          </p>
        </div>
      </div>

      {/* Kart 2: Günlük Faiz ve Stopaj Mantığı */}
      <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl flex flex-col gap-4">
        <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
          <div className="p-1.5 bg-indigo-500/10 rounded-lg border border-indigo-500/10">
            <PiggyBank className="w-4 h-4 text-indigo-400" />
          </div>
          Günlük Faiz ve Para Piyasası Fonları (PPF)
        </h4>
        <div className="text-xs text-slate-400 flex flex-col gap-2 leading-relaxed">
          <p>
            Paranızı her gün faiz kazandıracak şekilde değerlendirmek için vadeli mevduat hesaplarının yanı sıra 
            <strong className="text-slate-200"> Para Piyasası Fonları (PPF)</strong> veya <strong className="text-slate-200">Günlük Vadeli Hesaplar (Gecelik Faiz)</strong> tercih edilir.
          </p>
          <ul className="list-disc list-inside flex flex-col gap-1 text-slate-400 pl-1">
            <li>
              <strong className="text-slate-300">Bileşik Getiri:</strong> Günlük faizler her günün sonunda anaparaya eklenerek ertesi gün faiz getirmeye devam eder (Bileşik Faiz). Bu sistemde de bu formül kullanılmıştır.
            </li>
            <li>
              <strong className="text-slate-300">Stopaj Vergisi:</strong> Faiz gelirlerinden devlet tarafından yapılan otomatik vergi kesintisidir. Standart vadeli hesaplar ve para piyasası fonları için bu oran genellikle %7.5 seviyesindedir.
            </li>
            <li>
              <strong className="text-slate-300">Likidite:</strong> Para piyasası fonları hafta içi her gün mesai saatleri içinde anında nakde çevrilebilir ve herhangi bir vade kaybı yaşatmaz. Taksit günleri geldiğinde sadece taksit tutarı kadar fon satılarak ödeme yapılır.
            </li>
          </ul>
        </div>
      </div>

    </div>
  );
}
