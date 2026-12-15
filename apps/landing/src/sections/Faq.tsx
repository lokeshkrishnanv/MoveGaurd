/** FAQ: accessible accordion with deep links (#faq-<slug>) and a copy-link button per question. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Accordion, CopyButton, type AccordionItem } from '@moveguard/ui';
import { SECTIONS } from './content';
import { FAQ_ITEMS, faqAnchor } from './faqContent';
import { useReveal } from '../lib/motion';

/** The FAQ item id addressed by a location hash, or null. */
export function faqIdFromHash(hash: string): string | null {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  return FAQ_ITEMS.some((f) => faqAnchor(f.slug) === id) ? id : null;
}

export function Faq() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);
  const location = useLocation();
  const [open, setOpen] = useState<string[]>(() => {
    const id = faqIdFromHash(location.hash);
    return id ? [id] : [];
  });

  useEffect(() => {
    const id = faqIdFromHash(location.hash);
    if (id) setOpen((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, [location.hash, location.key]);

  const items = useMemo<AccordionItem[]>(
    () =>
      FAQ_ITEMS.map((f) => {
        const anchor = faqAnchor(f.slug);
        return {
          id: anchor,
          title: f.question,
          content: (
            <div className="lp-faq__answer">
              {f.answer.map((para) => (
                <p key={para.slice(0, 24)}>{para}</p>
              ))}
              <div className="lp-faq__actions">
                {f.link && (
                  <Link to={f.link.href} className="lp-faq__link">
                    {f.link.label}
                  </Link>
                )}
                <CopyButton
                  text={() => `${window.location.origin}/#${anchor}`}
                  label={`Copy link to “${f.question}”`}
                  copiedLabel="Link copied"
                  variant="ghost"
                  size="sm"
                  iconOnly
                />
              </div>
            </div>
          ),
        };
      }),
    [],
  );

  const s = SECTIONS.faq;
  return (
    <section id={s.id} className="lp-section lp-faq" aria-labelledby="faq-title" ref={root}>
      <div className="lp-container lp-faq__grid">
        <header className="lp-faq__head">
          <p className="mg-eyebrow lp-eyebrow">{s.eyebrow}</p>
          <h2 id="faq-title" className="lp-h2">
            {s.title}
          </h2>
          <p className="lp-faq__intro">
            Answers describe the hosted version, which runs entirely on your device without an account. Each question has its own link you can
            copy and share.
          </p>
        </header>
        <Accordion items={items} value={open} onValueChange={setOpen} headingLevel={3} className="lp-faq__list" />
      </div>
    </section>
  );
}
