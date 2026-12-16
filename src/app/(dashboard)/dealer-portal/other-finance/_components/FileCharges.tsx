'use client';

/** E-409 — wallet transaction summary: per file, the payment plan, what is paid and what is left. */
import Link from 'next/link';
import { CheckCircle2, Circle } from 'lucide-react';
import { Card, money } from './shared';
import type { FileCharge } from '@/lib/other-finance/payment-structure';

export function FileCharges({ files }: { files: FileCharge[] }) {
    if (!files.length) return null;
    return (
        <Card>
            <div className="border-b border-gray-100 px-5 py-4">
                <h2 className="text-base font-bold text-gray-900">Payments by file</h2>
                <p className="mt-0.5 text-sm text-gray-500">What each file has paid from the wallet, and what it still has to pay.</p>
            </div>
            <ul className="divide-y divide-gray-50">
                {files.map((f) => (
                    <li key={f.plan_id} className="px-5 py-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                                <Link href={`/dealer-portal/other-finance/${f.plan_id}`} className="text-sm font-bold text-gray-900 hover:text-[#0047AB]">{f.customer}</Link>
                                <p className="text-xs text-gray-500">{f.file_no} · {f.mode === 'full_file' ? 'One-time full payment' : 'Step-by-step payments'}</p>
                            </div>
                            <p className="text-right text-sm"><b className="text-gray-900">{money(f.paid)}</b> <span className="text-gray-500">paid of {money(f.total)}</span></p>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                            {f.steps.map((s) => (
                                <span key={s.label} className={`inline-flex items-center gap-1 text-xs ${s.paid ? 'text-emerald-700' : 'text-gray-500'}`}>
                                    {s.paid ? <CheckCircle2 className="h-3.5 w-3.5" aria-label="Paid" /> : <Circle className="h-3.5 w-3.5" aria-label="Not paid yet" />}{s.label} {money(s.amount)}
                                </span>
                            ))}
                        </div>
                    </li>
                ))}
            </ul>
        </Card>
    );
}
