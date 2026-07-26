import { CalculatorInputs, DaySimulation, CalculationResult } from '../types';

/**
 * Belirli bir işlem tarihi ve hesap kesim gününe göre bir sonraki hesap kesim tarihini bulur.
 */
export function getNextStatementDate(txDate: Date, statementDay: number): Date {
  const year = txDate.getFullYear();
  const month = txDate.getMonth(); // 0-11
  
  // Bulunulan ayın hesap kesim tarihini oluştur
  let candidate = new Date(year, month, statementDay);
  
  // Ay taşması kontrolü (örn. Şubat ayında 31. günü seçmek)
  if (candidate.getMonth() !== month) {
    candidate = new Date(year, month + 1, 0); // Ayın son gününe çek
  }
  
  // Eğer hesap kesim günü işlem gününden önce ise (örneğin işlem bugün ama hesap kesimi dün yapılmışsa),
  // bu işlem bir sonraki aya kalır.
  // İşlem günü hesap kesimi ile aynı gün veya daha önce ise mevcut ayın hesap kesimine dahil olur.
  if (candidate.getDate() < txDate.getDate()) {
    const nextMonth = month + 1;
    candidate = new Date(year, nextMonth, statementDay);
    
    // Yine ay taşması kontrolü
    if (candidate.getMonth() !== nextMonth % 12) {
      candidate = new Date(year, nextMonth + 1, 0);
    }
  }
  
  return candidate;
}

/**
 * Belirli bir hesap kesim tarihinden N ay sonraki hesap kesim tarihini hesaplar.
 */
export function getFutureStatementDate(firstStatementDate: Date, monthsAhead: number): Date {
  const year = firstStatementDate.getFullYear();
  const month = firstStatementDate.getMonth();
  const targetDay = firstStatementDate.getDate();
  
  const targetMonth = month + monthsAhead;
  let futureDate = new Date(year, targetMonth, targetDay);
  
  // Ay taşması kontrolü
  if (futureDate.getMonth() !== targetMonth % 12) {
    futureDate = new Date(year, targetMonth + 1, 0);
  }
  
  return futureDate;
}

/**
 * İki tarih arasındaki gün farkını hesaplar.
 */
export function getDaysDifference(d1: Date, d2: Date): number {
  const t1 = new Date(d1.getFullYear(), d1.getMonth(), d1.getDate()).getTime();
  const t2 = new Date(d2.getFullYear(), d2.getMonth(), d2.getDate()).getTime();
  const diffTime = t2 - t1;
  return Math.max(0, Math.round(diffTime / (1000 * 60 * 60 * 24)));
}

/**
 * Tarihi YYYY-MM-DD formatından Date nesnesine dönüştürür (lokal saat diliminde).
 */
export function parseLocalDate(dateStr: string): Date {
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }
  return new Date(dateStr);
}

/**
 * Tarihi DD.MM.YYYY formatında biçimlendirir.
 */
export function formatDateTurkish(date: Date): string {
  const d = date.getDate().toString().padStart(2, '0');
  const m = (date.getMonth() + 1).toString().padStart(2, '0');
  const y = date.getFullYear();
  return `${d}.${m}.${y}`;
}

export function calculateInsuranceComparison(inputs: CalculatorInputs): CalculationResult {
  const txDate = parseLocalDate(inputs.transactionDate);
  
  // 1. Birinci Hesap Kesim ve İlk Son Ödeme Tarihi
  const firstStatementDate = getNextStatementDate(txDate, inputs.statementDay);
  const firstDueDate = new Date(firstStatementDate);
  firstDueDate.setDate(firstDueDate.getDate() + 10); // Son ödeme 10 gün sonra
  
  // 2. Vade Farkı ve Toplam Ödeme Hesaplamaları
  const singleTotalPaid = inputs.cashPrice;
  const installmentTotalPaid = inputs.installmentTotalPrice;
  const installmentSurchargeAmount = Math.max(0, installmentTotalPaid - singleTotalPaid);
  
  const installmentCount = inputs.installmentCount;
  const installmentAmount = installmentTotalPaid / installmentCount;
  
  // 3. Taksit Ödeme Tarihlerini Hesaplama (Simülasyon Başlangıcı olan İlk Son Ödeme Tarihinden itibaren)
  const installmentDueDates: { 
    index: number; 
    date: Date; 
    dateStr: string; 
    days: number; // İlk Son Ödeme gününden (firstDueDate) itibaren geçen gün sayısı
    amount: number;
    periodInterest: number;
    cumulativeInterest: number;
    balanceBeforePayment: number;
    balanceAfterPayment: number;
  }[] = [];
  
  for (let i = 0; i < installmentCount; i++) {
    const statDate = getFutureStatementDate(firstStatementDate, i);
    const dueDate = new Date(statDate);
    dueDate.setDate(dueDate.getDate() + 10);
    
    // Gün farkını artık işlem tarihinden değil, İlk Son Ödeme gününden itibaren hesaplıyoruz!
    const daysFromStart = getDaysDifference(firstDueDate, dueDate);
    
    installmentDueDates.push({
      index: i + 1,
      date: dueDate,
      dateStr: formatDateTurkish(dueDate),
      days: daysFromStart,
      amount: installmentAmount,
      periodInterest: 0,
      cumulativeInterest: 0,
      balanceBeforePayment: 0,
      balanceAfterPayment: 0
    });
  }
  
  // Tek çekim ödeme tarihi ve süresi (İlk Son Ödeme Günü)
  const singleDueDate = firstDueDate;
  const singleDaysToPayment = 0; // İlk son ödeme gününde ödendiği için faiz simülasyonu başlangıcında (Grup 0) ödenir
  const singleDueDateStr = formatDateTurkish(singleDueDate);
  
  // 4. Günlük Net Faiz Oranı Hesaplama (Bileşik Faiz İçin)
  // r = (Yıllık Brüt Faiz * (1 - Stopaj)) / 365 / 100
  const dailyNetInterestRate = (inputs.interestRate * (1 - inputs.withholdingTax / 100)) / 365 / 100;
  
  // 5. Simülasyon
  // Simülasyon başlangıç sermayesi her zaman PEŞİN (tek çekim) fiyatıdır. Çünkü esas para maliyeti budur.
  const initialCapital = singleTotalPaid;
  
  // En son taksit gününe kadar simüle ediyoruz
  const maxDays = installmentDueDates[installmentDueDates.length - 1].days;
  const timeline: DaySimulation[] = [];
  
  let currentSingleBalance = initialCapital;
  let currentInstallmentBalance = initialCapital;
  
  let accumulatedSingleInterest = 0;
  let accumulatedInstallmentInterest = 0;
  
  // Günlük simülasyon döngüsü (0. günden maxDays. güne kadar)
  // 0. Gün = İlk Son Ödeme Günü (7 Ağustos). Bu günde ödemeler gerçekleşir.
  for (let d = 0; d <= maxDays; d++) {
    const simDate = new Date(firstDueDate);
    simDate.setDate(simDate.getDate() + d);
    const simDateStr = formatDateTurkish(simDate);
    
    // Faiz işletme (gün sonunda işler). 0. günden sonraki günlerde faiz işlemeye başlar.
    let singleInterestForDay = 0;
    let installmentInterestForDay = 0;
    
    if (d > 0) {
      // Tek çekim faiz hesabı (Eğer kasa boşalmadıysa)
      singleInterestForDay = currentSingleBalance * dailyNetInterestRate;
      currentSingleBalance += singleInterestForDay;
      accumulatedSingleInterest += singleInterestForDay;
      
      // Taksitli kasa faiz hesabı
      installmentInterestForDay = currentInstallmentBalance * dailyNetInterestRate;
      currentInstallmentBalance += installmentInterestForDay;
      accumulatedInstallmentInterest += installmentInterestForDay;
    }
    
    // Ödeme öncesi bakiye takibi (faiz eklenmiş hali)
    const beforeSingleBal = currentSingleBalance;
    const beforeInstallmentBal = currentInstallmentBalance;
    
    // Ödeme Kontrolleri
    let singlePaymentAmt = 0;
    let installmentPaymentAmt = 0;
    
    // Tek çekim ödemesi d = 0 gününde (İlk Son Ödeme Günü) gerçekleşir
    if (d === 0) {
      singlePaymentAmt = singleTotalPaid;
      currentSingleBalance -= singlePaymentAmt;
    }
    
    // Taksitli ödemeler
    const activeInstIdx = installmentDueDates.findIndex(inst => inst.days === d);
    if (activeInstIdx !== -1) {
      const activeInst = installmentDueDates[activeInstIdx];
      installmentPaymentAmt = activeInst.amount;
      
      // Bu taksit döneminde kazanılan faiz:
      // (Şu ana kadar biriken toplam faiz) - (Bir önceki taksitteki birikmiş faiz)
      const prevCumulativeInterest = activeInstIdx > 0 ? installmentDueDates[activeInstIdx - 1].cumulativeInterest : 0;
      const periodInterest = accumulatedInstallmentInterest - prevCumulativeInterest;
      
      installmentDueDates[activeInstIdx] = {
        ...activeInst,
        periodInterest: periodInterest,
        cumulativeInterest: accumulatedInstallmentInterest,
        balanceBeforePayment: beforeInstallmentBal,
        balanceAfterPayment: beforeInstallmentBal - installmentPaymentAmt
      };
      
      currentInstallmentBalance -= installmentPaymentAmt;
    }
    
    timeline.push({
      dayIndex: d,
      date: simDate,
      dateStr: simDateStr,
      singleBalance: currentSingleBalance,
      singleInterestEarned: accumulatedSingleInterest,
      singlePaymentAmount: singlePaymentAmt,
      installmentBalance: currentInstallmentBalance,
      installmentInterestEarned: accumulatedInstallmentInterest,
      installmentPaymentAmount: installmentPaymentAmt,
    });
  }
  
  // 6. Sonuçların Derlenmesi
  const singleTotalInterest = accumulatedSingleInterest;
  const singleNetCost = singleTotalPaid - singleTotalInterest;
  
  const installmentTotalInterest = accumulatedInstallmentInterest;
  const installmentNetCost = installmentTotalPaid - installmentTotalInterest;
  
  let winner: 'single' | 'installment' | 'equal' = 'equal';
  
  // Kullanıcının Excel mantığı:
  // Taksitli toplam ödeme ile peşin ödeme arasındaki fark (vade farkı) = installmentTotalPaid - singleTotalPaid
  // Taksitli durumda kazanılan toplam faiz = installmentTotalInterest
  // Kazanç veya kayıp = Taksitli Toplam Faiz - Vade Farkı
  // Eğer bu değer pozitif ise Taksitli avantajlıdır, negatif ise Peşin avantajlıdır.
  const netEarnings = installmentTotalInterest - installmentSurchargeAmount;
  const difference = Math.abs(netEarnings);
  
  if (netEarnings > 0) {
    winner = 'installment';
  } else if (netEarnings < 0) {
    winner = 'single';
  }
  
  const percentageGain = (difference / singleTotalPaid) * 100;
  
  return {
    inputs,
    dailyNetInterestRate,
    
    singleTotalPaid,
    singleTotalInterest,
    singleNetCost,
    singleDueDate,
    singleDueDateStr,
    singleDaysToPayment: getDaysDifference(txDate, singleDueDate),
    
    installmentTotalPaid,
    installmentTotalInterest,
    installmentNetCost,
    installmentSurchargeAmount,
    installmentDueDates,
    
    winner,
    difference,
    percentageGain,
    
    timeline
  };
}

export function calculateAcenteInsurance(inputs: AcenteCalculatorInputs): AcenteCalculationResult {
  const txDate = parseLocalDate(inputs.transactionDate);
  const collectionDate = parseLocalDate(inputs.collectionDate);
  
  const firstStatementDate = getNextStatementDate(txDate, inputs.statementDay);
  const firstDueDate = new Date(firstStatementDate);
  firstDueDate.setDate(firstDueDate.getDate() + 10);
  
  const dailyNetInterestRate = (inputs.interestRate * (1 - inputs.withholdingTax / 100)) / 365 / 100;
  
  const paymentCount = inputs.paymentMethod === 'single' ? 1 : inputs.installmentCount;
  const paymentAmount = inputs.policyPrice / paymentCount;
  
  const dueDates: {
    index: number;
    date: Date;
    dateStr: string;
    days: number;
    amount: number;
    periodInterest: number;
    cumulativeInterest: number;
    balanceBeforePayment: number;
    balanceAfterPayment: number;
  }[] = [];
  
  for (let i = 0; i < paymentCount; i++) {
    const statDate = getFutureStatementDate(firstStatementDate, i);
    const dueDate = new Date(statDate);
    dueDate.setDate(dueDate.getDate() + 10);
    
    const daysFromCollection = getDaysDifference(collectionDate, dueDate);
    
    dueDates.push({
      index: i + 1,
      date: dueDate,
      dateStr: formatDateTurkish(dueDate),
      days: daysFromCollection,
      amount: paymentAmount,
      periodInterest: 0,
      cumulativeInterest: 0,
      balanceBeforePayment: 0,
      balanceAfterPayment: 0
    });
  }
  
  const lastDueDate = dueDates[dueDates.length - 1].date;
  const maxDays = getDaysDifference(collectionDate, lastDueDate);
  
  const timeline: {
    dayIndex: number;
    date: Date;
    dateStr: string;
    balance: number;
    interestEarned: number;
    paymentAmount: number;
  }[] = [];
  
  let currentBalance = inputs.collectedAmount;
  let totalInterestEarned = 0;
  
  for (let d = 0; d <= maxDays; d++) {
    const simDate = new Date(collectionDate);
    simDate.setDate(simDate.getDate() + d);
    const simDateStr = formatDateTurkish(simDate);
    
    let interestForDay = 0;
    if (d > 0 && currentBalance > 0) {
      interestForDay = currentBalance * dailyNetInterestRate;
      currentBalance += interestForDay;
      totalInterestEarned += interestForDay;
    }
    
    const balanceBeforePayment = currentBalance;
    let paymentAmt = 0;
    
    const activePayIdx = dueDates.findIndex(p => p.days === d);
    if (activePayIdx !== -1) {
      const activePay = dueDates[activePayIdx];
      paymentAmt = activePay.amount;
      
      const prevCumulativeInterest = activePayIdx > 0 ? dueDates[activePayIdx - 1].cumulativeInterest : 0;
      const periodInterest = totalInterestEarned - prevCumulativeInterest;
      
      dueDates[activePayIdx] = {
        ...activePay,
        periodInterest: periodInterest,
        cumulativeInterest: totalInterestEarned,
        balanceBeforePayment: balanceBeforePayment,
        balanceAfterPayment: balanceBeforePayment - paymentAmt
      };
      
      currentBalance -= paymentAmt;
    }
    
    timeline.push({
      dayIndex: d,
      date: simDate,
      dateStr: simDateStr,
      balance: currentBalance,
      interestEarned: totalInterestEarned,
      paymentAmount: paymentAmt
    });
  }
  
  const netProfit = inputs.collectedAmount + totalInterestEarned - inputs.policyPrice;
  
  return {
    inputs,
    dailyNetInterestRate,
    totalCollected: inputs.collectedAmount,
    totalPaid: inputs.policyPrice,
    totalInterestEarned,
    netProfit,
    dueDates,
    timeline
  };
}
