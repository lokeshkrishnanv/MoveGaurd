/**
 * Repository access for features: `useRepository()` inside `<RepositoryProvider>`.
 * Cloud mode → CloudRepository (MoveGuard API); local mode → LocalRepository (IndexedDB on this device).
 */
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { API_BASE_URL, APP_MODE } from '../../config';
import { createApiClient } from '../api/client';
import { getCloudIdToken } from '../auth/firebase';
import { CloudRepository } from './cloud/CloudRepository';
import { LocalRepository } from './local/LocalRepository';
import type { Repository } from './types';

export * from './types';
export { LocalRepository, LOCAL_CAPABILITIES, isLocalRepository, summarizeRecord } from './local/LocalRepository';
export { CloudRepository } from './cloud/CloudRepository';
export {
  clearDeviceData,
  clearDeviceDataDeletedNote,
  DeviceDataBlockedError,
  DEVICE_DATABASES,
  noteDeviceDataDeleted,
  wasDeviceDataDeleted,
} from './deviceData';
export { userMessage, GENERIC_ERROR } from './userMessage';
export { downloadBlob, exportFileName } from './download';
export { assemblePassportReport, REPORT_NOTICE } from './report';

let instance: Repository | null = null;

/** The app-wide repository for the current mode (created on first use). */
export function getRepository(): Repository {
  if (instance) return instance;
  if (APP_MODE === 'cloud' && API_BASE_URL) {
    instance = new CloudRepository(createApiClient({ baseUrl: API_BASE_URL, getIdToken: getCloudIdToken }));
  } else if (APP_MODE === 'local') {
    instance = new LocalRepository();
  } else {
    throw new Error('MoveGuard is not configured: no repository is available.');
  }
  return instance;
}

const RepositoryContext = createContext<Repository | null>(null);

export interface RepositoryProviderProps {
  children?: ReactNode;
  /** Override for tests and previews. */
  repository?: Repository;
}

export function RepositoryProvider({ children, repository }: RepositoryProviderProps): ReactNode {
  return createElement(RepositoryContext.Provider, { value: repository ?? getRepository() }, children);
}

export function useRepository(): Repository {
  const repo = useContext(RepositoryContext);
  if (!repo) throw new Error('useRepository must be used inside <RepositoryProvider>.');
  return repo;
}
