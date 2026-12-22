// Shared types, mirroring the Firestore collections in the requirements
// doc (Section 17 — Data Model).

export type Role = "owner" | "manager" | "staff" | "receptionist";

export interface ServiceDoc {
  tenantId: string;
  branchId: string;
  name: string;
  category: string;
  durationMinutes: number;
  bufferMinutes: number;
  price: number;
  eligibleStaff: string[]; // staff ids who can perform this service
}

export interface StaffDoc {
  tenantId: string;
  branchId: string;
  name: string;
  role: Role;
  // Working hours per weekday, in the branch's local time zone, 24h "HH:mm".
  workingHours: Record<
    "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
    { start: string; end: string } | null
  >;
  timeOff: Array<{ start: string; end: string }>; // ISO timestamps
  commissionPercent?: number; // e.g. 40 = staff keeps 40% of ticket total they're assigned to
}

export interface StaffShiftDoc {
  tenantId: string;
  staffId: string;
  clockInAt: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp;
  clockOutAt: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp | null;
}

export type AppointmentStatus =
  | "pending_payment"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show";

export interface AppointmentDoc {
  tenantId: string;
  branchId: string;
  customerId: string;
  staffId: string;
  serviceIds: string[];
  startTime: FirebaseFirestore.Timestamp;
  endTime: FirebaseFirestore.Timestamp;
  status: AppointmentStatus;
  paymentStatus: "unpaid" | "deposit_paid" | "paid" | "refunded";
  createdAt: FirebaseFirestore.FieldValue;
}

export interface CreateAppointmentRequest {
  tenantId: string;
  branchId: string;
  staffId: string; // or "any" to auto-assign the first eligible available staff member
  serviceIds: string[];
  startTimeIso: string; // ISO 8601, in UTC
}

export interface ProductDoc {
  tenantId: string;
  branchId: string;
  name: string;
  sku: string;
  category: string;
  costPrice: number;
  retailPrice: number;
  stockLevel: number;
  lowStockThreshold: number;
  isBackBar: boolean; // true = used during service, never sold at retail
  supplier?: string; // lightweight vendor contact info — Section 10 of the requirements doc
}

export interface CheckoutLineItem {
  kind: "service" | "product";
  refId: string; // serviceId or productId
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface CheckoutRequest {
  tenantId: string;
  branchId: string;
  appointmentId?: string; // optional: walk-in sales may have no appointment
  customerId: string;
  staffId: string;
  lineItems: CheckoutLineItem[];
  discountPercent?: number;
  discountFlat?: number;
  promoCode?: string;
  /** Redeem one session from a purchased package instead of charging for that service line item. */
  packageRedemption?: { customerPackageId: string; serviceLineItemRefId: string };
  tip: number;
  taxRatePercent: number;
  payments: Array<{ method: "card" | "cash" | "wallet" | "gift_card"; amount: number; giftCardCode?: string }>;
}

export interface PromotionDoc {
  tenantId: string;
  code: string;
  discountType: "percent" | "flat";
  value: number;
  validFrom: FirebaseFirestore.Timestamp;
  validTo: FirebaseFirestore.Timestamp;
  usageLimit: number;
  usageCount: number;
  perCustomerLimit?: number; // Section 12: cap how many times one customer can reuse this code
}

export interface LoyaltyConfig {
  pointsPerCurrencyUnit: number; // e.g. 1 point per 10 spent
  redemptionValuePerPoint: number; // currency value of 1 point when redeemed
}

export interface PackageDoc {
  tenantId: string;
  branchId: string;
  name: string;
  serviceId: string; // the service this package's sessions redeem for
  sessionsIncluded: number;
  price: number;
  validityDays: number;
}

export interface CustomerPackageDoc {
  tenantId: string;
  customerId: string;
  packageId: string;
  serviceId: string;
  sessionsRemaining: number;
  purchasedAt: FirebaseFirestore.FieldValue;
  expiresAt: FirebaseFirestore.Timestamp;
}

export interface MembershipDoc {
  tenantId: string;
  name: string;
  monthlyPrice: number;
  discountPercent: number; // applied to every checkout while active
  stripePriceId: string; // a recurring Stripe Price created for this plan
}

export type MembershipStatus = "active" | "canceled" | "past_due";

export interface CustomerMembershipDoc {
  tenantId: string;
  customerId: string;
  membershipId: string;
  status: MembershipStatus;
  stripeSubscriptionId: string;
  currentPeriodEnd: FirebaseFirestore.Timestamp;
}

export type WaitlistStatus = "waiting" | "notified" | "booked" | "expired";

export interface WaitlistEntryDoc {
  tenantId: string;
  branchId: string;
  customerId: string;
  staffId: string; // specific staff id, or "any"
  serviceIds: string[];
  desiredDateIso: string; // the calendar day the customer wants (YYYY-MM-DD)
  status: WaitlistStatus;
  createdAt: FirebaseFirestore.FieldValue;
  notifiedAt?: FirebaseFirestore.FieldValue;
}

export interface GiftCardDoc {
  tenantId: string;
  code: string;
  initialValue: number;
  balance: number;
  issuedToCustomerId: string | null;
  status: "active" | "depleted";
  createdAt: FirebaseFirestore.FieldValue;
}
