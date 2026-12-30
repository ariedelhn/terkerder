import {
  LOAN_RATE,
  LOAN_SIZE,
  LOAN_STEP,
  LOAN_TERM,
  MAX_AUTO_LOANS,
  MAX_EMERGENCY_LOANS_PER_YEAR,
  DEBT_SERVICE_WARN_SHARE,
  DEBT_SERVICE_EARLY_SHARE,
} from "./constants.ts";
import type { Ledger } from "./types.ts";
import type { CityLoan } from "./types.ts";

/** Fixed yearly payment on a fully amortizing loan. */
export function loanPayment(principal: number, rate: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  if (rate <= 0) return Math.round(principal / years);
  const growth = (1 + rate) ** years;
  return Math.round((principal * rate * growth) / (growth - 1));
}

export function nextLoanRate(openLoans: number): number {
  const raw = LOAN_RATE + Math.max(0, openLoans) * LOAN_STEP;
  return Math.round(raw * 10000) / 10000;
}

/** A, B, … Z, then AA, AB, and so on, so names never collide. */
export function loanLetters(index: number): string {
  let n = index;
  let name = "";
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
}

function loanName(loans: CityLoan[]): string {
  const used = new Set(loans.map((loan) => loan.name));
  let index = 0;
  while (used.has(loanLetters(index))) index += 1;
  return loanLetters(index);
}

export function makeLoan(loans: CityLoan[], principal = LOAN_SIZE): CityLoan {
  const rate = nextLoanRate(loans.length);
  return {
    id: `loan-${Date.now()}-${loans.length}`,
    name: loanName(loans),
    rate,
    original: principal,
    balance: principal,
    paid: 0,
    term: LOAN_TERM,
    payment: loanPayment(principal, rate, LOAN_TERM),
  };
}

export function debtOf(loans: CityLoan[]): number {
  return loans.reduce((sum, loan) => sum + loan.balance, 0);
}

/** This year's bill. The last year clears whatever rounding is left. */
export function dueThisYear(loan: CityLoan): { interest: number; principal: number } {
  const yearsLeft = loan.term - loan.paid;
  if (yearsLeft <= 0 || loan.balance <= 0) return { interest: 0, principal: 0 };
  const interest = Math.round(loan.balance * loan.rate);
  if (yearsLeft === 1) return { interest, principal: loan.balance };
  const principal = Math.min(loan.balance, Math.max(0, loan.payment - interest));
  return { interest, principal };
}

export function interestRemaining(loan: CityLoan): number {
  let balance = loan.balance;
  let left = loan.term - loan.paid;
  let interest = 0;
  while (left > 0 && balance > 0) {
    const due =
      left === 1
        ? { interest: Math.round(balance * loan.rate), principal: balance }
        : {
            interest: Math.round(balance * loan.rate),
            principal: Math.min(
              balance,
              Math.max(0, loan.payment - Math.round(balance * loan.rate)),
            ),
          };
    interest += due.interest;
    balance -= due.principal;
    left -= 1;
  }
  return interest;
}

export function serviceLoans(loans: CityLoan[]): {
  interest: number;
  principal: number;
  loans: CityLoan[];
} {
  let interest = 0;
  let principal = 0;
  const next: CityLoan[] = [];
  for (const loan of loans) {
    const due = dueThisYear(loan);
    interest += due.interest;
    principal += due.principal;
    const balance = loan.balance - due.principal;
    if (balance > 1 && loan.paid + 1 < loan.term) {
      next.push({ ...loan, balance, paid: loan.paid + 1 });
    }
  }
  return { interest, principal, loans: next };
}

export function coverOverdraft(
  treasury: number,
  loans: CityLoan[],
): { treasury: number; loans: CityLoan[]; taken: CityLoan[] } {
  const taken: CityLoan[] = [];
  let cash = treasury;
  let book = loans;
  // Borrow enough to close a normal hole, but do not silently pile on unlimited debt.
  while (cash < 0 && taken.length < MAX_EMERGENCY_LOANS_PER_YEAR && book.length < MAX_AUTO_LOANS) {
    const loan = makeLoan(book);
    book = [...book, loan];
    cash += LOAN_SIZE;
    taken.push(loan);
  }
  return { treasury: cash, loans: book, taken };
}

export function loansFromBalance(debt: number): CityLoan[] {
  const loans: CityLoan[] = [];
  let left = Math.max(0, debt);
  while (left > 1_000) {
    const principal = Math.min(LOAN_SIZE, left);
    loans.push(makeLoan(loans, principal));
    left -= principal;
  }
  return loans;
}

/**
 * Chronicle labels for emergency borrowing at this close.
 * Loans taken in the same year are grouped into one line with the amount and yearly repayment.
 * The loan cap is noted once, in the year it is reached.
 */
export function loanLabels(
  before: Pick<Ledger, "events" | "loans">,
  taken: readonly CityLoan[],
  after: readonly CityLoan[],
  books: { interest?: number; principal?: number; taxRevenue: number },
): string[] {
  const labels: string[] = [];
  const m = (n: number) => (n / 1_000_000).toFixed(1) + "m";
  if (taken.length > 0) {
    const amount = taken.reduce((sum, loan) => sum + loan.original, 0);
    const yearly = taken.reduce((sum, loan) => sum + loan.payment, 0);
    labels.push(
      taken.length === 1
        ? "Emergency loan taken · " +
            m(amount) +
            " · repay " +
            m(yearly) +
            " a year for " +
            LOAN_TERM +
            " years"
        : "Emergency loans taken · " +
            taken.length +
            " loans · " +
            m(amount) +
            " · repay " +
            m(yearly) +
            " a year for " +
            LOAN_TERM +
            " years",
    );
  }
  const wasCapped = (before.loans ?? []).length >= MAX_AUTO_LOANS;
  if (after.length >= MAX_AUTO_LOANS && !wasCapped) {
    labels.push("Emergency loan limit reached · " + MAX_AUTO_LOANS + " loans");
  }
  const bill = (books.interest ?? 0) + (books.principal ?? 0);
  const share = books.taxRevenue > 0 ? bill / books.taxRevenue : 0;
  const warned = before.events.some((e) => e.label.startsWith(DEBT_WARN_LABEL));
  if (share > DEBT_SERVICE_WARN_SHARE && bill > 0 && !warned) {
    labels.push(DEBT_WARN_LABEL + " · " + Math.round(share * 100) + "% of tax revenue");
  }
  return labels;
}

export const DEBT_WARN_LABEL = "Loan repayments passed 15% of tax revenue";

export const DEBT_EARLY_LABEL = "Loan repayments building up";

/** Yearly repayments owed on the open loans, including loans taken at this close. */
export function owedYearlyRepayment(loans: readonly CityLoan[]): number {
  return loans.reduce((sum, loan) => sum + (loan.payment ?? 0), 0);
}

/**
 * One-time early chronicle note, once the city holds a second loan or the repayments now owed
 * reach 5% of tax revenue. A single routine loan stays quiet.
 */
export function earlyDebtLabel(
  before: Pick<Ledger, "events">,
  after: readonly CityLoan[],
  taxRevenue: number,
): string[] {
  if (before.events.some((e) => e.label.startsWith(DEBT_EARLY_LABEL))) return [];
  const owed = owedYearlyRepayment(after);
  const share = taxRevenue > 0 ? owed / taxRevenue : 0;
  if (after.length < 2 && !(after.length >= 1 && share >= DEBT_SERVICE_EARLY_SHARE)) return [];
  const m = (n: number) => (n / 1_000_000).toFixed(1) + "m";
  return [
    DEBT_EARLY_LABEL +
      " · " +
      after.length +
      " loans · " +
      m(owed) +
      " a year · " +
      Math.round(share * 100) +
      "% of tax revenue",
  ];
}
