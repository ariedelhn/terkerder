import {
  LOAN_RATE,
  LOAN_SIZE,
  LOAN_STEP,
  LOAN_TERM,
  MAX_AUTO_LOANS,
  MAX_EMERGENCY_LOANS_PER_YEAR,
} from "./constants.ts";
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
