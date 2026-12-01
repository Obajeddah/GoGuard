/**
 * One-time pick-up passes.
 *
 * A parent creates a temporary pass for someone else (an aunt, a driver, a
 * neighbour) with a name, a photo and a short life. The pass is an ordinary
 * guardian pass, so the gate scanner verifies it exactly like any other one;
 * this module only decides whether it is still usable and explains why not.
 *
 * The details live in the notice's message as JSON so no schema change is
 * needed, and a malformed message can never make a pass look valid.
 */
export const PICKUP_RELATIONSHIP = "One-time pickup";

/** How long a parent may let a one-time pass live. */
export const PICKUP_TTL_MINUTES = [30, 60, 120, 240] as const;
export type PickupTtl = (typeof PICKUP_TTL_MINUTES)[number];

export type PickupPassStatus =
  | "awaiting_selfie"
  | "selfie_ready"
  | "active"
  | "rejected"
  | "used"
  | "revoked";

export interface PickupPassMeta {
  expiresAt: string;
  ttlMinutes: number;
  status: PickupPassStatus;
  /** Secret in the link the collector opens to take their selfie. */
  selfieToken: string | null;
  /** Storage path of the selfie, once one has been sent. */
  selfiePath: string | null;
  /** How the collector knows the child, chosen by the parent. */
  relationship?: string | null;
  /** The collector's own phone, for the guard to call if needed. */
  phone?: string | null;
}

export type PickupPassState =
  | "awaiting_selfie"
  | "selfie_ready"
  | "active"
  | "expired"
  | "rejected"
  | "used"
  | "revoked";

const STATUSES: PickupPassStatus[] = [
  "awaiting_selfie",
  "selfie_ready",
  "active",
  "rejected",
  "used",
  "revoked",
];

/** Reads the pass details out of a notice message, or null if it is not one. */
export function parsePickupPassMessage(message: string | null | undefined): PickupPassMeta | null {
  if (!message) return null;
  try {
    const value = JSON.parse(message) as Partial<PickupPassMeta> | null;
    if (!value || typeof value !== "object") return null;
    if (typeof value.expiresAt !== "string" || Number.isNaN(Date.parse(value.expiresAt)))
      return null;
    if (typeof value.ttlMinutes !== "number" || value.ttlMinutes <= 0) return null;
    const status = STATUSES.includes(value.status as PickupPassStatus)
      ? (value.status as PickupPassStatus)
      : "awaiting_selfie";
    return {
      expiresAt: value.expiresAt,
      ttlMinutes: value.ttlMinutes,
      status,
      selfieToken: typeof value.selfieToken === "string" ? value.selfieToken : null,
      selfiePath: typeof value.selfiePath === "string" ? value.selfiePath : null,
      relationship: typeof value.relationship === "string" ? value.relationship : null,
      phone: typeof value.phone === "string" ? value.phone : null,
    };
  } catch {
    return null;
  }
}

export function pickupPassExpiry(ttlMinutes: number, now: Date): string {
  return new Date(now.getTime() + ttlMinutes * 60_000).toISOString();
}

/** The state to show a parent: time beats everything except a pass already spent. */
export function pickupPassState(meta: PickupPassMeta, now: Date): PickupPassState {
  if (meta.status === "used") return "used";
  if (meta.status === "revoked") return "revoked";
  if (Date.parse(meta.expiresAt) <= now.getTime()) return "expired";
  if (meta.status === "awaiting_selfie" || meta.status === "selfie_ready")
    return meta.status;
  if (meta.status === "rejected") return "rejected";
  return "active";
}

/**
 * Why the gate must not accept this pass, in words a guard can act on. Null
 * means it is usable right now.
 */
export function pickupPassProblem(
  meta: PickupPassMeta | null,
  now: Date,
): string | null {
  if (!meta) return "This one-time pass can't be checked. Call the parent before releasing.";
  switch (pickupPassState(meta, now)) {
    case "active":
      return null;
    case "used":
      return "This one-time pass has already been used.";
    case "revoked":
      return "The parent cancelled this one-time pass.";
    case "expired":
      return "This one-time pass has expired. Call the parent to make a new one.";
    case "awaiting_selfie":
      return "The parent hasn't approved a photo for this one-time pass yet.";
    case "selfie_ready":
      return "The collector's photo is still waiting for the parent to approve it.";
    case "rejected":
      return "The parent rejected the collector's photo, so this pass can't be used.";
  }
}

/** Short countdown for the parent's screen. */
export function pickupPassCountdown(expiresAt: string, now: Date): string {
  const left = Date.parse(expiresAt) - now.getTime();
  if (left <= 0) return "Expired";
  const minutes = Math.ceil(left / 60_000);
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m left` : `${hours}h left`;
}

/** Notice kinds that are for the school, never for the parent's own inbox. */
export const PARENT_INTERNAL_KINDS = [
  "parent_message",
  "parent_arriving",
  "pickup_pass",
  "absence_today",
  "pass_card_request",
  "pass_card_scan",
  "guardian_invite",
  "parent_device",
] as const;

export const ABSENCE_KIND = "absence_today";
export const ARRIVING_KIND = "parent_arriving";
export const SCHOOL_NOTE_KIND = "school_note";
export const PARENT_MESSAGE_KIND = "parent_message";
export const PICKUP_PASS_KIND = "pickup_pass";
export const GUARDIAN_INVITE_KIND = "guardian_invite";
export const PARENT_DEVICE_KIND = "parent_device";

/**
 * Sharing the family app with another guardian.
 *
 * The parent sends a link, the guardian asks for a code on their own phone, and
 * a 2-digit code appears in the parent's app. The guardian types it and their
 * phone joins the family. The code lives five minutes, so a screenshot is no
 * use to anybody.
 */
export const GUARDIAN_CODE_TTL_MINUTES = 5;

export interface GuardianInviteMeta {
  token: string;
  state: "open" | "claimed";
  code: string | null;
  codeExpiresAt: string | null;
  memberIds: string[];
  claimedAt: string | null;
  claimedDeviceLabel: string | null;
}

/** A two-digit code, never starting at zero so it reads as two digits. */
export function newGuardianCode(): string {
  return String(10 + Math.floor(Math.random() * 90));
}

export function parseGuardianInviteMessage(
  message: string | null | undefined,
): GuardianInviteMeta | null {
  if (!message) return null;
  try {
    const value = JSON.parse(message) as Partial<GuardianInviteMeta> | null;
    if (!value || typeof value !== "object") return null;
    if (typeof value.token !== "string" || value.token.length < 16) return null;
    return {
      token: value.token,
      state: value.state === "claimed" ? "claimed" : "open",
      code: typeof value.code === "string" ? value.code : null,
      codeExpiresAt: typeof value.codeExpiresAt === "string" ? value.codeExpiresAt : null,
      memberIds: Array.isArray(value.memberIds)
        ? value.memberIds.filter((id): id is string => typeof id === "string")
        : [],
      claimedAt: typeof value.claimedAt === "string" ? value.claimedAt : null,
      claimedDeviceLabel:
        typeof value.claimedDeviceLabel === "string" ? value.claimedDeviceLabel : null,
    };
  } catch {
    return null;
  }
}

/**
 * A phone that can open the family app. The first one is the family's own
 * phone: only it can take another phone off the account.
 */
export interface ParentDeviceMeta {
  deviceId: string;
  label: string;
  owner: boolean;
  joinedAt: string;
  userAgent: string | null;
  by: "first" | "invite";
}

export function parseParentDeviceMessage(
  message: string | null | undefined,
): ParentDeviceMeta | null {
  if (!message) return null;
  try {
    const value = JSON.parse(message) as Partial<ParentDeviceMeta> | null;
    if (!value || typeof value !== "object") return null;
    if (typeof value.deviceId !== "string" || value.deviceId.length < 6) return null;
    return {
      deviceId: value.deviceId,
      label: typeof value.label === "string" ? value.label : "A phone",
      owner: value.owner === true,
      joinedAt: typeof value.joinedAt === "string" ? value.joinedAt : new Date().toISOString(),
      userAgent: typeof value.userAgent === "string" ? value.userAgent : null,
      by: value.by === "invite" ? "invite" : "first",
    };
  } catch {
    return null;
  }
}

/**
 * A physical GoGuard Pass, for a guardian who cannot always carry a phone.
 *
 * The parent requests it from Settings, the school sets the price, and only the
 * school prints the card. The request lives in a notice's message as JSON, like
 * the one-time pass, so no schema change is needed.
 */
export const PASS_CARD_KIND = "pass_card_request";
/** A gate scan made with a printed card, kept so the record says so. */
export const PASS_CARD_SCAN_KIND = "pass_card_scan";

export type PassCardStatus = "requested" | "printed";

export interface PassCardMeta {
  price: number;
  status: PassCardStatus;
  requestedAt: string;
}

/** The price the school set for a physical card, or null when it offers none. */
export function cardPriceFromCalendar(calendar: unknown): number | null {
  const app = (calendar as { parent_app?: { physical_card_price?: unknown } } | null)?.parent_app;
  const value = Number(app?.physical_card_price);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

/** Reads a card request out of a notice message, or null if it is not one. */
export function parsePassCardMessage(message: string | null | undefined): PassCardMeta | null {
  if (!message) return null;
  try {
    const value = JSON.parse(message) as Partial<PassCardMeta> | null;
    if (!value || typeof value !== "object") return null;
    if (typeof value.price !== "number" || value.price < 0) return null;
    const status: PassCardStatus = value.status === "printed" ? "printed" : "requested";
    return {
      price: Math.round(value.price),
      status,
      requestedAt: typeof value.requestedAt === "string" ? value.requestedAt : "",
    };
  } catch {
    return null;
  }
}

/** Naira, the way a school office writes a price. */
export function naira(amount: number): string {
  return `\u20a6${Math.round(amount).toLocaleString("en-NG")}`;
}
