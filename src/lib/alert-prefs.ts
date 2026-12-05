/**
 * Which parent alerts a family wants.
 *
 * Kept apart from the push sender so the rules can be tested without a
 * database: a family can silence "the bus is near" without also silencing the
 * boarding and drop-off notices, and the other way round.
 */
export type AlertCategory = "bus_approaching" | "ride_updates" | "gate_scans" | "always";

export interface AlertPrefs {
  busApproaching: boolean;
  rideUpdates: boolean;
  gateScans: boolean;
}

/** A family with no saved choice hears everything. */
export const DEFAULT_ALERT_PREFS: AlertPrefs = {
  busApproaching: true,
  rideUpdates: true,
  gateScans: true,
};

/** Accept the database's snake_case row, or an empty/legacy value. */
export function normalizeAlertPrefs(raw: unknown): AlertPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_ALERT_PREFS };
  const row = raw as Record<string, unknown>;
  return {
    busApproaching: row["bus_approaching"] !== false,
    rideUpdates: row["ride_updates"] !== false,
    gateScans: row["gate_scans"] !== false,
  };
}

/** Should this category of push go out for the family's current choice? */
export function alertAllowed(prefs: AlertPrefs, category: AlertCategory): boolean {
  if (category === "always") return true;
  if (category === "bus_approaching") return prefs.busApproaching;
  if (category === "gate_scans") return prefs.gateScans;
  return prefs.rideUpdates;
}
