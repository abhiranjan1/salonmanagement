import { useEffect, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import firestore from "@react-native-firebase/firestore";
import functions from "@react-native-firebase/functions";
import auth from "@react-native-firebase/auth";
import * as WebBrowser from "expo-web-browser";

interface MembershipItem {
  id: string;
  name: string;
  monthlyPrice: number;
  discountPercent: number;
}

/**
 * Customer-facing membership plans, mobile — mirrors
 * `web/src/pages/BuyMembershipPage.tsx`. `createMembershipCheckout` returns
 * a hosted Stripe Checkout Session URL (subscriptions are set up through
 * Checkout, not an embedded PaymentElement — see that function's own
 * comment), so this opens it in an in-app browser tab rather than using
 * PaymentSheet like `PackagesScreen`/`GiftCardsScreen` do.
 */
export default function MembershipsScreen({ route }: any) {
  const { tenantId } = route.params ?? { tenantId: "demo-tenant" };
  const [memberships, setMemberships] = useState<MembershipItem[]>([]);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return firestore()
      .collection("tenants")
      .doc(tenantId)
      .collection("memberships")
      .onSnapshot((snap) => {
        setMemberships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      });
  }, [tenantId]);

  async function subscribe(membershipId: string) {
    if (!auth().currentUser) {
      setError("Please sign in to subscribe.");
      return;
    }
    setError(null);
    setLoadingId(membershipId);
    try {
      // No deep-link return URL configured in this scaffold, so success/
      // cancel both just close the in-app browser back to this screen —
      // the membership's own Firestore doc (kept current by
      // memberships/webhookEvents.ts) is the source of truth for whether
      // it actually went through, not this redirect.
      const result = await functions().httpsCallable("createMembershipCheckout")({
        tenantId,
        membershipId,
        successUrl: "https://example.com/salon-membership-complete",
        cancelUrl: "https://example.com/salon-membership-cancelled",
      });
      const { checkoutUrl } = result.data as { checkoutUrl: string };
      await WebBrowser.openBrowserAsync(checkoutUrl);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Memberships</Text>
      {error && <Text style={{ color: "crimson", marginBottom: 8 }}>{error}</Text>}
      <FlatList
        data={memberships}
        keyExtractor={(m) => m.id}
        ListEmptyComponent={<Text>No membership plans available yet.</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{item.name}</Text>
            <Text style={styles.cardSubtitle}>
              ${item.monthlyPrice.toFixed(2)}/month · {item.discountPercent}% off every visit
            </Text>
            <TouchableOpacity style={styles.buyButton} onPress={() => subscribe(item.id)} disabled={loadingId === item.id}>
              {loadingId === item.id ? <ActivityIndicator /> : <Text style={{ textAlign: "center" }}>Subscribe</Text>}
            </TouchableOpacity>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  title: { fontSize: 20, fontWeight: "600", marginBottom: 12 },
  card: { borderWidth: 1, borderColor: "#ddd", borderRadius: 8, padding: 16, marginBottom: 12 },
  cardTitle: { fontSize: 16, fontWeight: "600" },
  cardSubtitle: { marginTop: 4, marginBottom: 10, color: "#444" },
  buyButton: { padding: 12, backgroundColor: "#f3f4f6", borderRadius: 8 },
});
