// ค่าเสื่อมราคาแบบเส้นตรง "รายปี" เหลือมูลค่าซาก 1 บาท (ตามแบบร่างของอาจารย์)
// ปีที่ได้มานับเป็นปีแรกเต็มปี (ค่าตั้งต้นของเดโม ยังรอยืนยันว่าปีแรกคิดเต็มปีหรือตามสัดส่วน)
// คิดเป็นสตางค์จำนวนเต็ม: ค่าเสื่อมต่อปี = (ราคา − 1 บาท) ÷ อายุ ปัดลง เศษไปรวมที่ปีสุดท้าย ราคาสุทธิไม่ต่ำกว่า 1 บาท

export const SALVAGE_SATANG = 100;

export type YearRow = { fiscalYear: number; depreciation: number; accumulated: number; book: number };
export type Depreciation = {
  annual: number;
  yearsUsed: number;
  accumulated: number;
  book: number;
  fullyDepreciated: boolean;
  schedule: YearRow[];
};

export function depreciate(cost: number, startYear: number | null, lifeYears: number, asOfYear: number): Depreciation | null {
  if (startYear === null || lifeYears <= 0) return null;
  if (cost <= SALVAGE_SATANG)
    return { annual: 0, yearsUsed: 0, accumulated: 0, book: cost, fullyDepreciated: true, schedule: [] };
  const depreciable = cost - SALVAGE_SATANG;
  const annual = Math.floor(depreciable / lifeYears);
  const schedule: YearRow[] = [];
  let accumulated = 0;
  for (let i = 0; i < lifeYears; i++) {
    const amount = i === lifeYears - 1 ? depreciable - accumulated : annual;
    accumulated += amount;
    schedule.push({ fiscalYear: startYear + i, depreciation: amount, accumulated, book: cost - accumulated });
  }
  const yearsUsed = Math.max(0, Math.min(lifeYears, asOfYear - startYear + 1));
  const acc = yearsUsed === 0 ? 0 : schedule[yearsUsed - 1].accumulated;
  return {
    annual,
    yearsUsed,
    accumulated: acc,
    book: cost - acc,
    fullyDepreciated: yearsUsed >= lifeYears,
    schedule,
  };
}
