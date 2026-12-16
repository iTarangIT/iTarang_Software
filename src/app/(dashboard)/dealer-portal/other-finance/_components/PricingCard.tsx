'use client';

/**
 * Other/Self Finance — the payment plan iTarang set for this dealer. Read only
 * since E-409: the plan, the checks and the amounts are the Sales Head's.
 */
import { Layers, Receipt } from 'lucide-react';
import { Card, money, useOtherFinance } from './shared';

type View = { mode: 'step' | 'full_file'; per_file: number; sentence: string; lines: Array<{ key: string; label: string; amount: number; when: string }> };

export function PricingCard() {
    const { data: v } = useOtherFinance<View>('/api/dealer/other-finance/charge-mode');
    if (!v) return null;
    const full = v.mode === 'full_file';
    return (
        <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-[240px] flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold text-gray-500">{full ? <Receipt className="h-4 w-4 text-[#0047AB]" /> : <Layers className="h-4 w-4 text-[#0047AB]" />} Your payment plan</p>
                    <h2 className="mt-1 text-lg font-bold text-gray-900">{full ? 'One-time full payment' : 'Step-by-step payments'}</h2>
                    <p className="mt-1 max-w-prose text-sm text-gray-600">{v.sentence}</p>
                    <p className="mt-2 text-xs text-gray-500">Set by iTarang. Ask your sales contact to change it.</p>
                </div>
                <p className="text-right"><span className="block text-3xl font-extrabold text-gray-900">{money(v.per_file)}</span><span className="text-xs text-gray-500">per complete file</span></p>
            </div>
            {!full && (
                <ul className="mt-4 divide-y divide-gray-50 border-t border-gray-100 text-sm">
                    {v.lines.map((l) => <li key={l.key} className="flex justify-between gap-3 py-2 text-gray-700"><span>{l.label} <span className="text-gray-400">· {l.when}</span></span><b className="text-gray-900">{money(l.amount)}</b></li>)}
                </ul>
            )}
        </Card>
    );
}
