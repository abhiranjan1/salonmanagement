import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";

interface CatalogItem {
  id: string;
  name: string;
  price?: number;
  retailPrice?: number;
  branchId?: string;
}

interface LineItem {
  kind: "service" | "product";
  refId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

interface CustomerPackage {
  id: string;
  packageId: string;
  serviceId: string;
  sessionsRemaining: number;
}

/**
 * Front-desk / stylist checkout — Section 7.2 and 9 of the requirements
 * doc. Builds a ticket of services + retail products, applies a promo
 * code, package-session redemption, gift-card payment and active-membership
 * discount, splits payment, and calls the `checkoutTicket` Cloud Function —
 * the only place a sale is actually recorded (stock decrement, package/
 * gift-card balance, and loyalty points all happen there, inside one
 * transaction). The discount preview below mirrors the server's math so the
 * payment amount sent matches what `checkoutTicket` computes; `checkoutTicket`
 * remains the source of truth and will reject a mismatched payment.
 */
export default function CheckoutPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [search] = useSearchParams();
  const appointmentId = search.get("appointmentId") ?? undefined;
  const customerId = search.get("customerId") ?? "";
  const staffId = search.get("staffId") ?? "";

  const [branchId, setBranchId] = useState(search.get("branchId") ?? "main");
  const [services, setServices] = useState<CatalogItem[]>([]);
  const [products, setProducts] = useState<CatalogItem[]>([]);
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [promoCode, setPromoCode] = useState("");
  const [promoDiscountPercent, setPromoDiscountPercent] = useState(0);
  const [promoDiscountFlat, setPromoDiscountFlat] = useState(0);
  const [membershipDiscountPercent, setMembershipDiscountPercent] = useState(0);
  const [customerPackages, setCustomerPackages] = useState<CustomerPackage[]>([]);
  const [redeemPackageId, setRedeemPackageId] = useState<string>("");
  const [tip, setTip] = useState(0);
  const [taxRatePercent, setTaxRatePercent] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<"card" | "cash" | "gift_card">("card");
  const [giftCardCode, setGiftCardCode] = useState("");
  const [result, setResult] = useState<{ total: number; ticketId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      const [serviceSnap, productSnap] = await Promise.all([
        getDocs(collection(db, "tenants", tenantId, "services")),
        getDocs(collection(db, "tenants", tenantId, "products")),
      ]);
      const loadedServices: CatalogItem[] = serviceSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      setServices(loadedServices);
      setProducts(productSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));

      // Pre-fill the ticket with the services the customer actually booked,
      // so front desk isn't re-picking from scratch for a normal checkout.
      if (appointmentId) {
        const apptSnap = await getDoc(doc(db, "appointments", appointmentId));
        if (apptSnap.data()?.branchId) setBranchId(apptSnap.data()!.branchId);
        const serviceIds: string[] = apptSnap.data()?.serviceIds ?? [];
        const prefilled = serviceIds
          .map((id) => loadedServices.find((s) => s.id === id))
          .filter((s): s is CatalogItem => !!s)
          .map((s) => ({ kind: "service" as const, refId: s.id, name: s.name, quantity: 1, unitPrice: s.price ?? 0 }));
        setLineItems(prefilled);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, appointmentId]);

  // Active membership discount + usable packages for this customer, loaded
  // once we know who's checking out.
  useEffect(() => {
    if (!tenantId || !customerId) return;
    (async () => {
      const membershipSnap = await getDocs(
        query(
          collection(db, "customerMemberships"),
          where("tenantId", "==", tenantId),
          where("customerId", "==", customerId),
          where("status", "==", "active")
        )
      );
      if (!membershipSnap.empty) {
        const membershipId = membershipSnap.docs[0].data().membershipId;
        const membershipDoc = await getDoc(doc(db, "tenants", tenantId, "memberships", membershipId));
        setMembershipDiscountPercent(membershipDoc.data()?.discountPercent ?? 0);
      } else {
        setMembershipDiscountPercent(0);
      }

      const packagesSnap = await getDocs(
        query(
          collection(db, "customerPackages"),
          where("tenantId", "==", tenantId),
          where("customerId", "==", customerId)
        )
      );
      setCustomerPackages(
        packagesSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((p: CustomerPackage) => p.sessionsRemaining > 0)
      );
    })();
  }, [tenantId, customerId]);

  async function applyPromoCode() {
    if (!tenantId || !promoCode) {
      setPromoDiscountPercent(0);
      setPromoDiscountFlat(0);
      return;
    }
    const snap = await getDocs(
      query(collection(db, "tenants", tenantId, "promotions"), where("code", "==", promoCode.toUpperCase()))
    );
    if (snap.empty) {
      setError("Promo code not found.");
      return;
    }
    const promo = snap.docs[0].data() as any;
    setError(null);
    if (promo.discountType === "percent") {
      setPromoDiscountPercent(promo.value);
      setPromoDiscountFlat(0);
    } else {
      setPromoDiscountFlat(promo.value);
      setPromoDiscountPercent(0);
    }
  }

  function addLine(kind: "service" | "product", item: CatalogItem) {
    const unitPrice = kind === "service" ? item.price ?? 0 : item.retailPrice ?? 0;
    setLineItems((prev) => {
      const existing = prev.find((li) => li.kind === kind && li.refId === item.id);
      if (existing) {
        return prev.map((li) => (li === existing ? { ...li, quantity: li.quantity + 1 } : li));
      }
      return [...prev, { kind, refId: item.id, name: item.name, quantity: 1, unitPrice }];
    });
    // Picking a different service invalidates a previously chosen redemption target.
  }

  // Services in the cart that match a package the customer still has
  // sessions on — these are offered as "redeem instead of charge" options.
  const redeemableLineItems = useMemo(
    () =>
      lineItems.filter(
        (li) => li.kind === "service" && customerPackages.some((p) => p.serviceId === li.refId)
      ),
    [lineItems, customerPackages]
  );
  const redeemedPackage = customerPackages.find((p) => p.id === redeemPackageId);
  const redeemedLineItem = redeemedPackage
    ? lineItems.find((li) => li.kind === "service" && li.refId === redeemedPackage.serviceId)
    : undefined;

  const rawSubtotal = lineItems.reduce((s, li) => s + li.unitPrice * li.quantity, 0);
  const packageCoveredAmount = redeemedLineItem ? redeemedLineItem.unitPrice * redeemedLineItem.quantity : 0;
  const subtotal = rawSubtotal - packageCoveredAmount;
  const discount =
    promoDiscountFlat +
    subtotal * (promoDiscountPercent / 100) +
    subtotal * (membershipDiscountPercent / 100);
  const taxable = Math.max(0, subtotal - discount);
  const tax = taxable * (taxRatePercent / 100);
  const total = Math.round((taxable + tax + tip) * 100) / 100;

  async function completeCheckout() {
    if (!tenantId) return;
    setError(null);
    if (paymentMethod === "gift_card" && !giftCardCode) {
      setError("Enter the gift card code.");
      return;
    }
    try {
      const checkoutTicket = httpsCallable(functions, "checkoutTicket");
      const res = await checkoutTicket({
        tenantId,
        branchId,
        appointmentId,
        customerId,
        staffId,
        lineItems,
        promoCode: promoCode || undefined,
        packageRedemption:
          redeemedPackage && redeemedLineItem
            ? { customerPackageId: redeemedPackage.id, serviceLineItemRefId: redeemedLineItem.refId }
            : undefined,
        tip,
        taxRatePercent,
        payments: [
          {
            method: paymentMethod,
            amount: total,
            giftCardCode: paymentMethod === "gift_card" ? giftCardCode : undefined,
          },
        ],
      });
      setResult(res.data as any);
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (result) {
    return (
      <main style={{ maxWidth: 480, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
        <h1>Payment received</h1>
        <p>Ticket <code>{result.ticketId}</code> — total {result.total.toFixed(2)}</p>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Checkout</h1>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
        <div>
          <h3>Services ({branchId})</h3>
          {services.filter((s) => s.branchId === branchId).map((s) => (
            <button key={s.id} style={{ display: "block", width: "100%", textAlign: "left", padding: 8, marginBottom: 4 }} onClick={() => addLine("service", s)}>
              {s.name} — {s.price}
            </button>
          ))}
          <h3>Products</h3>
          {products.filter((p) => p.branchId === branchId).map((p) => (
            <button key={p.id} style={{ display: "block", width: "100%", textAlign: "left", padding: 8, marginBottom: 4 }} onClick={() => addLine("product", p)}>
              {p.name} — {p.retailPrice}
            </button>
          ))}
        </div>

        <div>
          <h3>Ticket</h3>
          {lineItems.map((li) => (
            <div key={`${li.kind}-${li.refId}`} style={{ display: "flex", justifyContent: "space-between" }}>
              <span>
                {li.name} × {li.quantity}
                {redeemedLineItem === li && " (package session)"}
              </span>
              <span>{redeemedLineItem === li ? "0.00" : (li.unitPrice * li.quantity).toFixed(2)}</span>
            </div>
          ))}
          <hr />

          {redeemableLineItems.length > 0 && (
            <label style={{ display: "block", marginBottom: 8 }}>
              Redeem package
              <select value={redeemPackageId} onChange={(e) => setRedeemPackageId(e.target.value)}>
                <option value="">None</option>
                {customerPackages
                  .filter((p) => redeemableLineItems.some((li) => li.refId === p.serviceId))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.serviceId} — {p.sessionsRemaining} left
                    </option>
                  ))}
              </select>
            </label>
          )}

          <label style={{ display: "block", marginBottom: 8 }}>
            Promo code{" "}
            <input value={promoCode} onChange={(e) => setPromoCode(e.target.value)} onBlur={applyPromoCode} />
          </label>
          {membershipDiscountPercent > 0 && (
            <p style={{ color: "#2a7", margin: "4px 0" }}>Member discount: {membershipDiscountPercent}% applied</p>
          )}
          <label style={{ display: "block", marginBottom: 8 }}>
            Tip <input type="number" value={tip} onChange={(e) => setTip(Number(e.target.value))} />
          </label>
          <label style={{ display: "block", marginBottom: 8 }}>
            Tax % <input type="number" value={taxRatePercent} onChange={(e) => setTaxRatePercent(Number(e.target.value))} />
          </label>
          <label style={{ display: "block", marginBottom: 8 }}>
            Payment method
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as any)}>
              <option value="card">Card</option>
              <option value="cash">Cash</option>
              <option value="gift_card">Gift card</option>
            </select>
          </label>
          {paymentMethod === "gift_card" && (
            <label style={{ display: "block", marginBottom: 8 }}>
              Gift card code <input value={giftCardCode} onChange={(e) => setGiftCardCode(e.target.value)} />
            </label>
          )}

          <p>Subtotal: {subtotal.toFixed(2)}</p>
          {discount > 0 && <p>Discount: -{discount.toFixed(2)}</p>}
          <p>Tax: {tax.toFixed(2)}</p>
          <p style={{ fontWeight: "bold" }}>Total: {total.toFixed(2)}</p>
          <button onClick={completeCheckout} disabled={lineItems.length === 0}>Charge</button>
          {error && <p style={{ color: "crimson" }}>{error}</p>}
        </div>
      </div>
    </main>
  );
}
