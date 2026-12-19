/**
 * Service worker entry. vitePlugin.ts bundles it into /sw.js (one classic script without imports) after the app
 * build and replaces __MG_SW_MANIFEST__ with that build's manifest. The app registers it from main.tsx
 * (services/offline), in production builds only.
 */
import type { ServiceWorkerManifest } from './manifest';
import type { SwScope } from './types';
import { startServiceWorker } from './worker';

declare const __MG_SW_MANIFEST__: ServiceWorkerManifest;

startServiceWorker(globalThis as unknown as SwScope, __MG_SW_MANIFEST__);
