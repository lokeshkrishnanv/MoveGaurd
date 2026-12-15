import { LegalPage } from './LegalPage';
import { PRIVACY_SECTIONS } from './legalContent';

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      description="How MoveGuard handles your data: on-device video processing, keypoint-based analysis, what is stored on your device, and what cloud accounts would store."
      path="/privacy"
      intro="This policy explains what MoveGuard processes, where it is stored and the choices you have. In short: camera video never leaves your device, and the hosted version keeps all of your data in your browser."
      sections={PRIVACY_SECTIONS}
      related={{ label: 'Read the terms of service', to: '/terms' }}
    />
  );
}
