import React, { useState, useRef, useEffect } from 'react';
import { DaySimulation } from '../types';

interface VisualChartProps {
  timeline: DaySimulation[];
  installmentCount: number;
}

export default function VisualChart({ timeline, installmentCount }: VisualChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 500, height: 260 });
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  // ResizeObserver ile responsive boyut takibi
  useEffect(() => {
    if (!containerRef.current) return;
    
    const resizeObserver = new ResizeObserver((entries) => {
      if (!entries || entries.length === 0) return;
      const { width, height } = entries[0].contentRect;
      // Minimum boyut koruması
      setDimensions({
        width: Math.max(width, 280),
        height: Math.max(height, 200)
      });
    });

    resizeObserver.observe(containerRef.current);
    return () => resizeObserver.disconnect();
  }, []);

  if (timeline.length === 0) return null;

  // Grafikteki maksimum bakiye değerini bul (Y ekseni üst sınırı için)
  const maxBalance = Math.max(
    ...timeline.map(d => Math.max(d.singleBalance, d.installmentBalance))
  ) * 1.05; // %5 marj ekle

  const padding = { top: 20, right: 20, bottom: 40, left: 60 };
  const graphWidth = dimensions.width - padding.left - padding.right;
  const graphHeight = dimensions.height - padding.top - padding.bottom;

  // Koordinat dönüşüm fonksiyonları
  const getX = (index: number) => {
    return padding.left + (index / (timeline.length - 1)) * graphWidth;
  };

  const getY = (val: number) => {
    // 0 bakiye grafiğin en altında, maxBalance en üstünde olacak
    return padding.top + graphHeight - (val / maxBalance) * graphHeight;
  };

  // SVG Çizgilerini Oluştur (Path)
  let singlePath = '';
  let singleAreaPath = '';
  let installmentPath = '';
  let installmentAreaPath = '';

  timeline.forEach((point, i) => {
    const x = getX(i);
    const ySingle = getY(point.singleBalance);
    const yInstallment = getY(point.installmentBalance);

    if (i === 0) {
      singlePath = `M ${x} ${ySingle}`;
      singleAreaPath = `M ${x} ${padding.top + graphHeight} L ${x} ${ySingle}`;
      
      installmentPath = `M ${x} ${yInstallment}`;
      installmentAreaPath = `M ${x} ${padding.top + graphHeight} L ${x} ${yInstallment}`;
    } else {
      singlePath += ` L ${x} ${ySingle}`;
      singleAreaPath += ` L ${x} ${ySingle}`;
      
      installmentPath += ` L ${x} ${yInstallment}`;
      installmentAreaPath += ` L ${x} ${yInstallment}`;
    }

    if (i === timeline.length - 1) {
      singleAreaPath += ` L ${x} ${padding.top + graphHeight} Z`;
      installmentAreaPath += ` L ${x} ${padding.top + graphHeight} Z`;
    }
  });

  // Ödeme noktalarını tespit et (Dikey kesikli çizgiler için)
  const singlePaymentDays = timeline.filter(d => d.singlePaymentAmount > 0);
  const installmentPaymentDays = timeline.filter(d => d.installmentPaymentAmount > 0);

  // Mouse hareketlerine göre hover tespiti
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement, MouseEvent>) => {
    if (!containerRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mouseX = e.clientX - rect.left - padding.left;
    
    if (mouseX < 0 || mouseX > graphWidth) {
      setHoverIndex(null);
      return;
    }

    const pct = mouseX / graphWidth;
    const rawIndex = Math.round(pct * (timeline.length - 1));
    const index = Math.min(Math.max(0, rawIndex), timeline.length - 1);
    setHoverIndex(index);
  };

  const handleMouseLeave = () => {
    setHoverIndex(null);
  };

  // Para birimi biçimlendirme
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(val);
  };

  const hoveredData = hoverIndex !== null ? timeline[hoverIndex] : null;

  return (
    <div className="w-full bg-slate-900 rounded-2xl border border-slate-800 p-6 shadow-xl flex flex-col h-full" id="chart-container-card">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
        <div>
          <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse"></span>
            Nakit Akış Simülasyonu
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Zaman içindeki kasa bakiyelerinin değişimi (Günlük)
          </p>
        </div>
        
        {/* Göstergeler */}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-xs bg-indigo-500 block"></span>
            <span className="font-semibold text-slate-300">Taksitli Kasa</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-xs bg-cyan-500 block"></span>
            <span className="font-semibold text-slate-300">Tek Çekim Kasa</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-rose-450 block"></span>
            <span className="font-semibold text-slate-300">Ödemeler</span>
          </div>
        </div>
      </div>

      {/* SVG Grafik Alanı */}
      <div ref={containerRef} className="w-full flex-1 relative min-h-[220px]" style={{ height: '100%' }}>
        <svg
          width={dimensions.width}
          height={dimensions.height}
          className="overflow-visible cursor-crosshair select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          id="simulation-svg-chart"
        >
          {/* Tanımlamalar (Gradient vb.) */}
          <defs>
            <linearGradient id="installmentGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366f1" stopOpacity="0.15" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="singleGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Yatay Kılavuz Çizgileri ve Y Ekseni Etiketleri */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
            const val = maxBalance * ratio;
            const y = getY(val);
            return (
              <g key={i} className="opacity-30">
                <line
                  x1={padding.left}
                  y1={y}
                  x2={padding.left + graphWidth}
                  y2={y}
                  stroke="#334155"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <text
                  x={padding.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {formatCurrency(val)}
                </text>
              </g>
            );
          })}

          {/* X Ekseni Etiketleri (Zamana göre) */}
          {timeline.length > 0 && [0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
            const index = Math.round((timeline.length - 1) * ratio);
            const point = timeline[index];
            const x = getX(index);
            return (
              <text
                key={i}
                x={x}
                y={padding.top + graphHeight + 18}
                textAnchor="middle"
                className="fill-slate-500 font-sans text-[10px] opacity-80"
              >
                {point.dayIndex === 0 ? 'Bugün' : `${point.dayIndex}. Gün`}
              </text>
            );
          })}

          {/* Alan Çizimleri (Gradients) */}
          <path d={installmentAreaPath} fill="url(#installmentGrad)" />
          <path d={singleAreaPath} fill="url(#singleGrad)" />

          {/* Dikey Ödeme Çizgileri (Tek Çekim) */}
          {singlePaymentDays.map((point, idx) => (
            <line
              key={`single-pay-${idx}`}
              x1={getX(point.dayIndex)}
              y1={padding.top}
              x2={getX(point.dayIndex)}
              y2={padding.top + graphHeight}
              stroke="#06b6d4"
              strokeWidth="1.5"
              strokeDasharray="2 2"
              className="opacity-60"
            />
          ))}

          {/* Dikey Ödeme Çizgileri (Taksitli) */}
          {installmentPaymentDays.map((point, idx) => (
            <line
              key={`inst-pay-${idx}`}
              x1={getX(point.dayIndex)}
              y1={padding.top}
              x2={getX(point.dayIndex)}
              y2={padding.top + graphHeight}
              stroke="#f43f5e"
              strokeWidth="1"
              strokeDasharray="3 3"
              className="opacity-70"
            />
          ))}

          {/* Çizgiler (Paths) */}
          <path
            d={singlePath}
            fill="none"
            stroke="#06b6d4"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="transition-all duration-300"
          />
          <path
            d={installmentPath}
            fill="none"
            stroke="#6366f1"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="transition-all duration-300"
          />

          {/* Hover dikey çizgisi ve noktaları */}
          {hoverIndex !== null && hoveredData && (
            <g>
              <line
                x1={getX(hoverIndex)}
                y1={padding.top}
                x2={getX(hoverIndex)}
                y2={padding.top + graphHeight}
                stroke="#475569"
                strokeWidth="1"
                className="opacity-50"
              />
              {/* Taksitli Nokta */}
              <circle
                cx={getX(hoverIndex)}
                cy={getY(hoveredData.installmentBalance)}
                r="5"
                fill="#6366f1"
                stroke="#ffffff"
                strokeWidth="1.5"
                className="shadow-sm"
              />
              {/* Tek Çekim Nokta */}
              <circle
                cx={getX(hoverIndex)}
                cy={getY(hoveredData.singleBalance)}
                r="5"
                fill="#06b6d4"
                stroke="#ffffff"
                strokeWidth="1.5"
                className="shadow-sm"
              />
            </g>
          )}
        </svg>

        {/* Hover Tooltip Card (Absolute positioned overlay HTML) */}
        {hoverIndex !== null && hoveredData && (
          <div
            className="absolute z-10 bg-slate-950 border border-slate-800 rounded-xl p-3 shadow-2xl pointer-events-none text-xs flex flex-col gap-2 transition-all duration-75 backdrop-blur-md min-w-[200px]"
            style={{
              left: `${Math.min(
                dimensions.width - 220,
                Math.max(10, getX(hoverIndex) - 100)
              )}px`,
              top: `${Math.max(10, Math.min(getY(hoveredData.installmentBalance) - 110, graphHeight - 70))}px`,
            }}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 font-semibold text-slate-200">
              <span>{hoveredData.dateStr}</span>
              <span className="text-[10px] text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-1.5 py-0.5 rounded-sm">
                {hoveredData.dayIndex === 0 ? 'Bugün' : `${hoveredData.dayIndex}. Gün`}
              </span>
            </div>
            
            <div className="flex flex-col gap-1 font-sans text-slate-300">
              {/* Taksitli */}
              <div className="flex items-center justify-between">
                <span className="text-slate-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
                  Taksitli Bakiye:
                </span>
                <span className="font-semibold text-slate-100">
                  {formatCurrency(hoveredData.installmentBalance)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px] border-b border-dashed border-slate-850 pb-1 mb-1">
                <span className="text-slate-500">Toplam Faiz Kazancı:</span>
                <span className="font-medium text-emerald-400">
                  +{formatCurrency(hoveredData.installmentInterestEarned)}
                </span>
              </div>

              {/* Tek Çekim */}
              <div className="flex items-center justify-between">
                <span className="text-slate-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-500"></span>
                  Tek Çekim Bakiye:
                </span>
                <span className="font-semibold text-slate-100">
                  {formatCurrency(hoveredData.singleBalance)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-500">Toplam Faiz Kazancı:</span>
                <span className="font-medium text-cyan-400">
                  +{formatCurrency(hoveredData.singleInterestEarned)}
                </span>
              </div>
            </div>

            {/* O gün bir ödeme varsa */}
            {(hoveredData.singlePaymentAmount > 0 || hoveredData.installmentPaymentAmount > 0) && (
              <div className="bg-rose-950/40 text-[10px] text-rose-300 rounded-lg p-1.5 flex flex-col gap-0.5 border border-rose-900/30">
                {hoveredData.singlePaymentAmount > 0 && (
                  <div className="flex justify-between">
                    <span>Tek Çekim Ödemesi:</span>
                    <span className="font-bold">-{formatCurrency(hoveredData.singlePaymentAmount)}</span>
                  </div>
                )}
                {hoveredData.installmentPaymentAmount > 0 && (
                  <div className="flex justify-between">
                    <span>Taksit Ödemesi:</span>
                    <span className="font-bold">-{formatCurrency(hoveredData.installmentPaymentAmount)}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
