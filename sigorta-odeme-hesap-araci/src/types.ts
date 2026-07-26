export interface CalculatorInputs {
  cashPrice: number; // Sigorta Şirketinin Peşin (Tek Çekim) İstediği Tutar (₺)
  installmentTotalPrice: number; // Sigorta Şirketinin Taksitli Toplam İstediği Tutar (₺)
  statementDay: number;
  installmentCount: number;
  interestRate: number; // Yıllık brüt faiz oranı (%) - Bankada görünen tabela faizi
  withholdingTax: number; // Mevduat Stopaj Kesintisi (%)
  transactionDate: string; // YYYY-MM-DD
}

export interface DaySimulation {
  dayIndex: number;
  date: Date;
  dateStr: string;
  
  // Tek çekim senaryosu
  singleBalance: number;
  singleInterestEarned: number;
  singlePaymentAmount: number;
  
  // Taksitli senaryo
  installmentBalance: number;
  installmentInterestEarned: number;
  installmentPaymentAmount: number;
}

export interface PaymentMilestone {
  installmentIndex: number; // 0 for single, 1..N for installments
  date: Date;
  dateStr: string;
  daysFromStart: number;
  paymentAmount: number;
  remainingBalanceBefore: number;
  remainingBalanceAfter: number;
  interestEarnedPeriod: number;
}

export interface CalculationResult {
  inputs: CalculatorInputs;
  dailyNetInterestRate: number;
  
  // Tek çekim özetleri
  singleTotalPaid: number;
  singleTotalInterest: number;
  singleNetCost: number;
  singleDueDate: Date;
  singleDueDateStr: string;
  singleDaysToPayment: number;
  
  // Taksitli özetleri
  installmentTotalPaid: number;
  installmentTotalInterest: number;
  installmentNetCost: number;
  installmentSurchargeAmount: number;
  installmentDueDates: { 
    index: number; 
    date: Date; 
    dateStr: string; 
    days: number; 
    amount: number;
    periodInterest: number;
    cumulativeInterest: number;
    balanceBeforePayment: number;
    balanceAfterPayment: number;
  }[];
  
  // Karşılaştırma sonuçları
  winner: 'single' | 'installment' | 'equal';
  difference: number; // Pozitif fark
  percentageGain: number;
  
  // Grafik/Simülasyon verisi
  timeline: DaySimulation[];
}

export interface AcenteCalculatorInputs {
  policyPrice: number; // Sigorta Poliçe Ücreti (Acentenin sigorta şirketine ödeyeceği tutar)
  collectedAmount: number; // Müşteriden Alınan Ücret
  collectionDate: string; // Müşteriden tahsilat tarihi (YYYY-MM-DD)
  statementDay: number; // Acente kart hesap kesim günü (1-31)
  paymentMethod: 'single' | 'installment'; // Acentenin kart ödeme yöntemi
  installmentCount: number; // Taksit Adedi (taksitli ise)
  interestRate: number; // Yıllık brüt faiz oranı (%)
  withholdingTax: number; // Stopaj kesintisi (%)
  transactionDate: string; // Poliçe kesim/işlem tarihi (YYYY-MM-DD)
}

export interface AcenteCalculationResult {
  inputs: AcenteCalculatorInputs;
  dailyNetInterestRate: number;
  totalCollected: number;
  totalPaid: number;
  totalInterestEarned: number;
  netProfit: number; // Müşteriden Alınan + Faiz - Ödenen
  dueDates: {
    index: number;
    date: Date;
    dateStr: string;
    days: number;
    amount: number;
    periodInterest: number;
    cumulativeInterest: number;
    balanceBeforePayment: number;
    balanceAfterPayment: number;
  }[];
  timeline: {
    dayIndex: number;
    date: Date;
    dateStr: string;
    balance: number;
    interestEarned: number;
    paymentAmount: number;
  }[];
}
