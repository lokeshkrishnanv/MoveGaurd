import { LEGAL_UPDATED } from '../config';
import { PAGE_META } from '../pageMeta';
import { LegalPage } from './LegalPage';
import { PRIVACY_SECTIONS } from './legalContent';

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      meta={PAGE_META.privacy}
      updated={LEGAL_UPDATED.privacy}
      intro="This policy explains what MoveGuard processes, where it is stored and the choices you have. In short: camera video never leaves your device, and the hosted version keeps your profile, assessments and routines in your browser. The optional AI coach sends a summary of one result to Google Gemini, and its answer to ElevenLabs, only when you ask it to."
      sections={PRIVACY_SECTIONS}
      related={{ label: 'Read the terms of service', to: '/terms' }}
    />
  );
}
