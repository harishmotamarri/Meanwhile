import { useState } from 'react';
import { STRINGS } from '../strings/en';
import type { SupportItem } from '../types';

interface SupportPageProps {
  items: SupportItem[];
}

export function SupportPage({ items }: SupportPageProps) {
  const [filter, setFilter] = useState<string>('all');
  const categories = [
    'all',
    'wellbeing',
    'academic',
    'finance',
    'accommodation',
    'peer',
    'other',
    'urgent',
  ] as const;

  const visible = filter === 'all' ? items : items.filter((i) => i.category === filter);

  return (
    <section aria-labelledby="support-heading" className="mx-auto max-w-4xl space-y-6">
      <div className="border-b border-[#e1e6e3] pb-5">
        <h1 id="support-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
          {STRINGS.support.heading}
        </h1>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
          {STRINGS.support.subheading}
        </p>

        <div className="mt-5 flex flex-wrap gap-1.5" role="group" aria-label="Support categories">
          {categories.map((cat) => {
            const label =
              cat === 'all' ? STRINGS.support.filterAll : STRINGS.support.filterCategories[cat];
            const active = filter === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(cat)}
                className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 hover:shadow-sm motion-safe:hover:-translate-y-0.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                  active
                    ? 'bg-[#1a6354] text-white'
                    : 'border border-[#e1e6e3] bg-white text-[#52655e] hover:bg-[#f3f5f4] hover:text-[#132620]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {visible.map((item) => (
          <article
            key={item.id}
            className="rounded-xl border border-[#e1e6e3] bg-white p-6 transition-all duration-200 hover:border-[#c5d8d1] hover:shadow-md motion-safe:hover:-translate-y-1"
          >
            <p className="text-xs font-medium text-[#52655e]">
              {item.category} · {item.contact_label}
            </p>
            <h2 className="mt-1.5 text-base font-bold text-[#132620]">{item.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#52655e]">{item.description}</p>
            <p className="mt-3 font-mono-num text-xs font-semibold text-[#1a6354]">
              {item.contact_value}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
