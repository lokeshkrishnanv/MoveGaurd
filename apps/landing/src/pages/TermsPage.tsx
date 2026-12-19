import { LEGAL_UPDATED } from '../config';
import { PAGE_META } from '../pageMeta';
import { LegalPage } from './LegalPage';
import { TERMS_SECTIONS } from './legalContent';

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      meta={PAGE_META.terms}
      updated={LEGAL_UPDATED.terms}
      intro="These terms set out how you may use MoveGuard and what you can expect from it. Please read the health and safety section before your first assessment."
      sections={TERMS_SECTIONS}
      related={{ label: 'Read the privacy policy', to: '/privacy' }}
    />
  );
}
