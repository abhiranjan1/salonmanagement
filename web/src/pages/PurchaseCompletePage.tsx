import { Link, useParams, useSearchParams } from "react-router-dom";

/**
 * Landing page Stripe redirects to after a package or gift-card purchase
 * (Section 9). Unlike appointment payment, there's no single Firestore doc
 * to subscribe to here (the webhook creates a brand-new customerPackages /
 * giftCards doc, whose id we don't know client-side), so this is a simple
 * confirmation + link back, rather than a live status listener.
 */
export default function PurchaseCompletePage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [search] = useSearchParams();
  const kind = search.get("kind") ?? "purchase";

  return (
    <main style={{ maxWidth: 420, margin: "0 auto", padding: 24, fontFamily: "sans-serif", textAlign: "center" }}>
      <h1>Thanks! 🎉</h1>
      <p>
        Your {kind === "package" ? "package" : kind === "gift_card" ? "gift card" : "purchase"} is being processed.
        It'll show up on your profile within a few seconds of payment confirming.
      </p>
      <p>
        <Link to="/profile">Go to my profile</Link>
        {" · "}
        <Link to={`/salon/${tenantId}`}>Back to salon</Link>
      </p>
    </main>
  );
}
