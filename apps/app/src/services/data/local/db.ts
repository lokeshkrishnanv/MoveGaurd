/** IndexedDB schema of the device-only repository (database `moveguard-local`). */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AssessmentRecord, AssessmentType, Baseline, RoutineLog, RoutinePlan, UserProfile } from '@moveguard/core';
import type { ConsentAcceptance } from '../../auth/types';

export const LOCAL_DB_NAME = 'moveguard-local';
export const LOCAL_DB_VERSION = 1;

export type { ConsentAcceptance };

/** The device profile: the identity used in local mode (no password, no server). */
export interface DeviceRecord {
  uid: string;
  createdAt: string;
  /** false after "Sign out"; data stays until deleted in Settings */
  signedIn: boolean;
  consent?: ConsentAcceptance;
}

export interface LocalDbSchema extends DBSchema {
  profile: { key: string; value: UserProfile };
  assessments: { key: string; value: AssessmentRecord; indexes: { clientSessionId: string; createdAt: string } };
  baselines: { key: AssessmentType; value: Baseline };
  routines: { key: string; value: RoutinePlan };
  routineLogs: { key: string; value: RoutineLog; indexes: { clientLogId: string; routineId: string; startedAt: string } };
  meta: { key: string; value: DeviceRecord | string };
}

export type LocalDb = IDBPDatabase<LocalDbSchema>;

export const PROFILE_KEY = 'current';
export const DEVICE_KEY = 'device';
export const CURRENT_ROUTINE_KEY = 'currentRoutineId';

/** Opens (and creates or upgrades) the database. `onClose` runs when another tab needs it closed. */
export function openLocalDb(onClose: () => void): Promise<LocalDb> {
  return openDB<LocalDbSchema>(LOCAL_DB_NAME, LOCAL_DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('profile');
        const assessments = db.createObjectStore('assessments', { keyPath: 'id' });
        assessments.createIndex('clientSessionId', 'clientSessionId', { unique: true });
        assessments.createIndex('createdAt', 'createdAt');
        db.createObjectStore('baselines', { keyPath: 'type' });
        db.createObjectStore('routines', { keyPath: 'id' });
        const logs = db.createObjectStore('routineLogs', { keyPath: 'id' });
        logs.createIndex('clientLogId', 'clientLogId', { unique: true });
        logs.createIndex('routineId', 'routineId');
        logs.createIndex('startedAt', 'startedAt');
        db.createObjectStore('meta');
      }
    },
    blocking(_current, _next, event) {
      // Another tab is upgrading or deleting the database: close so it can proceed.
      (event.target as IDBDatabase | null)?.close();
      onClose();
    },
    terminated() {
      onClose();
    },
  });
}
