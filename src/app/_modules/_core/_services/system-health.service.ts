import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from 'src/environments/environment';

export type SystemHealthStatus = 'ok' | 'warning' | 'critical' | 'unknown';

export interface DiskUsage {
  status: SystemHealthStatus;
  reason?: string;
  path?: string;
  total_bytes?: number;
  used_bytes?: number;
  free_bytes?: number;
  used_percent?: number;
  history?: { date: string; used_percent: number }[];
}

export interface UploadKind {
  record_type: string;
  name: string;
  count: number;
  total_bytes: number;
}

export interface LargestBlob {
  filename: string;
  content_type: string | null;
  byte_size: number;
  created_at: string | null;
}

export interface MonthlyUpload {
  month: string;
  count: number;
  total_bytes: number;
}

export interface SystemHealthData {
  generated_at: string;
  status: SystemHealthStatus;
  thresholds: { warning_percent: number; critical_percent: number };
  disk: DiskUsage;
  uploads: {
    blob_count: number;
    total_bytes: number;
    unattached_count: number;
    by_kind: UploadKind[];
    largest: LargestBlob[];
  };
  database: {
    size_bytes: number | null;
    largest_tables: { name: string; total_bytes: number }[];
  };
  growth: {
    months: MonthlyUpload[];
    avg_bytes_per_month: number;
    months_until_full: number | null;
  };
  /**
   * Versandweg und Ablauf des Client-Secrets für den Mailversand über
   * Microsoft Graph (api#771). Fehlt bei einer API ohne diese Änderung.
   */
  mail?: MailTransportHealth;
  operations: {
    version: string;
    environment: string;
    pending_migrations: boolean | null;
    rails_root_path: string;
  };
}

export interface MailTransportHealth {
  /** `graph` oder `smtp` (bei Mailpit im Staging ebenfalls `smtp`). */
  delivery_method: string;
  /** JJJJ-MM-TT, `null` ohne GRAPH_SECRET_EXPIRES_ON. */
  secret_expires_on: string | null;
  secret_days_left: number | null;
  /** Versand über Graph, aber kein gültiges Ablaufdatum hinterlegt (gelb). */
  secret_expiry_missing?: boolean;
  status: SystemHealthStatus;
}

/**
 * Eine dauerhaft abgewiesene Adresse. Ausgewertet wird die Sperre serverseitig
 * vor dem Router; die Maske hier ist nur die Pflege.
 */
export interface BlockedIp {
  id: number;
  ip: string;
  reason: string;
  created_at: string;
  created_by_name: string | null;
}

/** Kurzfassung für die Hinweisstreifen: Zustand der Platte und des Mail-Secrets. */
export interface SystemHealthSummary {
  status: SystemHealthStatus;
  used_percent: number | null;
  free_bytes: number | null;
  /** Fehlt bei einer API ohne api#771, daher optional. */
  mail_secret?: {
    status: SystemHealthStatus;
    expires_on: string | null;
    days_left: number | null;
    expiry_missing?: boolean;
  };
}

/** Daten für den Streifen „Mail-Secret läuft ab“. */
export interface CriticalMailSecret {
  /** Ablaufdatum als TT.MM.JJJJ. */
  expiresOn: string;
  daysLeft: number;
  expired: boolean;
  /** Übersetzungsschlüssel des Streifens, passend zu den Resttagen. */
  messageKey: string;
}

/**
 * Wortlaut nach Resttagen: „heute“, „1 Tag“, „n Tage“, „abgelaufen“. Transloco
 * kennt hier keine Pluralformen, deshalb je Fall ein eigener Schlüssel.
 */
export function mailSecretDaysKey(
  daysLeft: number,
  keys: { expired: string; today: string; oneDay: string; days: string }
): string {
  if (daysLeft < 0) return keys.expired;
  if (daysLeft === 0) return keys.today;
  if (daysLeft === 1) return keys.oneDay;
  return keys.days;
}

/** JJJJ-MM-TT als TT.MM.JJJJ, ohne Umweg über Zeitzonen. */
export function formatIsoDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}.${month}.${year}`;
}

/**
 * Streifen nur im kritischen Zustand (höchstens 7 Tage bis zum Ablauf oder
 * abgelaufen), sonst `null`.
 */
export function criticalMailSecret(
  summary: SystemHealthSummary | null
): CriticalMailSecret | null {
  const secret = summary?.mail_secret;
  if (
    !secret ||
    secret.status !== 'critical' ||
    !secret.expires_on ||
    secret.days_left === null
  ) {
    return null;
  }
  return {
    expiresOn: formatIsoDate(secret.expires_on),
    daysLeft: secret.days_left,
    expired: secret.days_left < 0,
    messageKey: mailSecretDaysKey(secret.days_left, {
      expired: 'systemHealth.mailSecretExpired',
      today: 'systemHealth.mailSecretToday',
      oneDay: 'systemHealth.mailSecretOneDay',
      days: 'systemHealth.mailSecretCritical',
    }),
  };
}

@Injectable({
  providedIn: 'root',
})
export class SystemHealthService {
  constructor(private http: HttpClient) {}

  getSystemHealth() {
    return this.http.get<SystemHealthData>(
      environment.apiURL + 'admin/system_health'
    );
  }

  // Sperrliste: eigene Endpunkte, nicht Teil von system_health. Die Kennzahlen
  // dort werden bei jedem Seitenaufruf frisch erhoben; die Sperrliste ändert
  // sich selten und soll das nicht mitschleppen.
  getBlockedIps() {
    return this.http.get<BlockedIp[]>(environment.apiURL + 'admin/blocked_ips');
  }

  createBlockedIp(ip: string, reason: string) {
    return this.http.post<BlockedIp>(environment.apiURL + 'admin/blocked_ips', {
      blocked_ip: { ip, reason },
    });
  }

  deleteBlockedIp(id: number) {
    return this.http.delete(environment.apiURL + 'admin/blocked_ips/' + id);
  }

  // Bewusst ein eigener, schlanker Aufruf: Der Streifen wird bei jedem App-Start
  // eines Admins geladen und soll dafür nicht die Aufschlüsselungen und
  // Tabellengrößen mitberechnen lassen.
  getSummary() {
    return this.http.get<SystemHealthSummary>(
      environment.apiURL + 'admin/system_health/summary'
    );
  }
}
