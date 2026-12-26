/**
 * OPENING THE DATABASE ON THE PHONE
 *
 * The data lives in one file on the phone, "buckets.db", managed by SQLite.
 * SQLite is the small database built into every Android phone and iPhone.
 * This file opens it and wraps it in the five functions from db.ts.
 */

import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import type { Db } from './db';
import { migrate } from './schema';

export async function openDatabase(): Promise<Db> {
  const raw = await SQLite.openDatabaseAsync('buckets.db');

  // Two settings for this connection:
  // WAL makes writes faster and safer if the app is closed mid-write (phones only).
  if (Platform.OS !== 'web') await raw.execAsync('PRAGMA journal_mode = WAL');
  // Without this line SQLite does not enforce the "REFERENCES" rules in schema.ts.
  await raw.execAsync('PRAGMA foreign_keys = ON');

  const db: Db = {
    execAsync: (sql) => raw.execAsync(sql),
    runAsync: async (sql, params) => {
      await raw.runAsync(sql, params);
    },
    getAllAsync: <T,>(sql: string, params: (string | number | null)[]) => raw.getAllAsync<T>(sql, params),
    getFirstAsync: <T,>(sql: string, params: (string | number | null)[]) => raw.getFirstAsync<T>(sql, params),
    withTransactionAsync: (task) => raw.withTransactionAsync(task),
  };

  await migrate(db);
  return db;
}
