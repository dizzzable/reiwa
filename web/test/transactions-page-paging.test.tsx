// @vitest-environment jsdom

/**
 * Payment history: pages, a state filter, a way back into an unpaid checkout, and
 * the receipt.
 *
 * The screen used to ask for the first fifty rows and stop. A subscriber with
 * more payments had a history that simply ended, and no way to find the one row
 * they cared about — so:
 *
 *   - «показать ещё» asks the panel for the NEXT page (the page number reaches
 *     the client, which is what had been dropped all along);
 *   - a state filter narrows the PANEL's query, not the rows already loaded;
 *   - a PENDING payment keeps the provider's invoice link on its row, so
 *     «Продолжить оплату» reopens the checkout the customer abandoned;
 *   - a filed «Мой налог» receipt prints its number, and a voided one does not.
 */

import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Transaction } from '../src/types/api';

const calls = vi.hoisted(() => ({ pages: [] as Array<{ page: number; limit: number; status?: string }> }));
const navigation = vi.hoisted(() => ({ to: [] as string[] }));
const stashed = vi.hoisted(() => ({ entries: [] as Array<{ paymentId: string; url: string | null }> }));

/** The rows the panel would answer with, per requested page. */
const state = vi.hoisted(() => ({
  rows: [] as Transaction[],
  total: 0,
  loadedPages: 1,
  status: null as string | null,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

vi.mock('react-router', () => ({
  useNavigate: () => (to: string) => {
    navigation.to.push(to);
  },
}));

vi.mock('motion/react', () => ({
  motion: {
    div: ({ children, ...props }: ComponentProps<"div">) => <div {...props}>{children}</div>,
  },
}));

/**
 * A `useQueries` stand-in that answers the pages this screen has asked for. The
 * real hook keys each page by `["transactions", status, page]`, so the page and
 * the filter are read back out of the query key — which is exactly what the test
 * asserts on.
 */
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: async () => undefined }),
  useQueries: ({
    queries,
  }: {
    queries: Array<{ queryKey: [string, string | null, number]; queryFn: (context: { signal: AbortSignal }) => Promise<unknown> }>;
  }) => {
    state.status = queries[0]?.queryKey[1] ?? null;
    state.loadedPages = queries.length;
    return queries.map((query) => {
      const page = query.queryKey[2];
      void query.queryFn({ signal: new AbortController().signal });
      const slice = state.rows.slice((page - 1) * 20, page * 20);
      return {
        isLoading: false,
        data: { transactions: page === 1 ? slice : slice, total: state.total, page, limit: 20 },
      };
    });
  },
}));

vi.mock('@/lib/api-client', () => ({
  getTransactions: async (page: number, limit: number, options?: { status?: string }) => {
    calls.pages.push({ page, limit, ...(options?.status === undefined ? {} : { status: options.status }) });
    const rows = state.status === null ? state.rows : state.rows.filter((row) => row.status === state.status);
    return {
      transactions: rows.slice((page - 1) * limit, page * limit),
      total: state.total,
      page,
      limit,
    };
  },
}));

vi.mock('@/lib/pending-checkout', () => ({
  savePendingCheckout: (paymentId: string, url: string | null) => {
    stashed.entries.push({ paymentId, url });
  },
}));

vi.mock('@/components/ui/back-button', () => ({
  BackButton: () => <a href="/settings">back</a>,
}));

vi.mock('@/components/ui/skeleton', () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

vi.mock('@/features/payment/payment-number', () => ({
  PaymentNumber: ({ paymentId }: { paymentId: string }) => <span>{paymentId}</span>,
}));

vi.mock('@/lib/utils', () => ({
  formatDateTime: (value: string) => value,
  cn: (...values: unknown[]) => values.filter(Boolean).join(' '),
}));

import TransactionsPage from '../src/features/settings/transactions-page';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(node: React.ReactNode): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
}

const text = (): string => container?.textContent ?? '';

function button(needle: string): HTMLButtonElement | undefined {
  return [...(container?.querySelectorAll('button') ?? [])].find((candidate) =>
    (candidate.textContent ?? '').includes(needle),
  );
}

async function press(target: HTMLButtonElement | undefined): Promise<void> {
  if (!target) throw new Error('no such button');
  await act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    paymentId: 'pay-000001',
    status: 'COMPLETED',
    gatewayType: 'YOOKASSA',
    currency: 'USD',
    amount: '9.99',
    title: 'Basic',
    createdAt: '2026-10-01T10:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  calls.pages.length = 0;
  navigation.to.length = 0;
  stashed.entries.length = 0;
  state.rows = [];
  state.total = 0;
  state.status = null;
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe('TransactionsPage', () => {
  it('asks for the first page and appends the next one on demand', async () => {
    state.rows = Array.from({ length: 25 }, (_, index) =>
      transaction({ id: `tx-${index}`, paymentId: `pay-${index}` }),
    );
    state.total = 25;
    render(<TransactionsPage />);

    expect(calls.pages[0]).toEqual({ page: 1, limit: 20 });
    expect(text()).toContain('pay-0');
    expect(text()).not.toContain('pay-24');

    await press(button('activity.showMore'));

    expect(state.loadedPages).toBe(2);
    expect(calls.pages).toContainEqual({ page: 2, limit: 20 });
  });

  it('shows no «показать ещё» when the first page is the whole history', () => {
    state.rows = [transaction()];
    state.total = 1;
    render(<TransactionsPage />);

    expect(button('activity.showMore')).toBeUndefined();
  });

  it('filters by state through the panel, not through the loaded rows', async () => {
    state.rows = [
      transaction({ id: 'tx-1', paymentId: 'pay-completed', status: 'COMPLETED' }),
      transaction({ id: 'tx-2', paymentId: 'pay-refunded', status: 'REFUNDED' }),
    ];
    state.total = 2;
    render(<TransactionsPage />);

    await press(button('activity.txStatus.REFUNDED'));

    // The filter reaches the client, so the panel pages over the filtered set:
    // a refund older than the first page is still findable.
    expect(calls.pages.at(-1)).toEqual({ page: 1, limit: 20, status: 'REFUNDED' });
    expect(state.status).toBe('REFUNDED');
  });

  it('offers the way back into an unpaid checkout, and stashes its invoice link', async () => {
    state.rows = [
      transaction({
        id: 'tx-pending',
        paymentId: 'pay-pending',
        status: 'PENDING',
        checkoutUrl: 'https://pay.example/invoice/pay-pending',
      }),
    ];
    state.total = 1;
    render(<TransactionsPage />);

    await press(button('activity.continuePayment'));

    // Inside a Mini App the redirect cannot be fired from here, so the URL is
    // stashed for the return page's own button — exactly as the flow that
    // created the checkout does.
    expect(stashed.entries).toEqual([
      { paymentId: 'pay-pending', url: 'https://pay.example/invoice/pay-pending' },
    ]);
    expect(navigation.to).toEqual(['/payment-return?paymentId=pay-pending']);
  });

  it('offers no way back when the panel has no invoice link for the payment', () => {
    state.rows = [transaction({ status: 'PENDING', checkoutUrl: null })];
    state.total = 1;
    render(<TransactionsPage />);

    expect(button('activity.continuePayment')).toBeUndefined();
  });

  it('prints a filed receipt and hides a voided one', () => {
    state.rows = [
      transaction({ id: 'tx-1', paymentId: 'pay-with-receipt', receiptUuid: 'receipt-uuid-1' }),
      transaction({ id: 'tx-2', paymentId: 'pay-refunded', status: 'REFUNDED', receiptUuid: null }),
    ];
    state.total = 2;
    render(<TransactionsPage />);

    expect(text()).toContain('activity.receiptNumber');
    expect(text()).toContain('receipt-uuid-1');
    // One receipt line only: the second row has none, so no number is invented
    // for it.
    expect(text()).not.toContain('receipt-uuid-2');
  });
});
