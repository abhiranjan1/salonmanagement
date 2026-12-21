import { useEffect, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from "react-native";
import firestore from "@react-native-firebase/firestore";
import functions from "@react-native-firebase/functions";
import auth from "@react-native-firebase/auth";
import { useStripe } from "@stripe/stripe-react-native";

interface PackageItem {
  id: string;
  name: string;
  serviceId: string;
  sessionsIncluded: number;
  price: number;
  validityDays: number;
}

/**
 * Customer-facing package store, mobile — mirrors `web/src/pages/BuyPackagePage.tsx`.
 * `purchasePackage` returns a PaymentIntent `clientSecret`; the native
 * equivalent of the web's embedded Stripe Elements form is Stripe's
 * PaymentSheet (`@stripe/stripe-react-native`), which this presents
 * directly rather than redirecting to a web page.
 */
export default function PackagesScreen({ route }: any) {
  const { tenantId } = route.params ?? { tenantId: "demo-tenant" };
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return firestore()
      .collection("tenants")
      .doc(tenantId)
      .collection("packages")
      .onSnapshot((snap) => {
        setPackages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      });
  }, [tenantId]);

  async function buy(pkg: PackageItem) {
    if (!auth().currentUser) {
      setError("Please sign in to buy a package.");
      return;
    }
    setError(null);
    setBuyingId(pkg.id);
    try {
      const result = await functions().httpsCallable("purchasePackage")({ tenantId, packageId: pkg.id });
      const { clientSecret } = result.data as { clientSecret: string };

      const { error: initError } = await initPaymentSheet({
        paymentIntentClientSecret: clientSecret,
        merchantDisplayName: "Salon",
        // Apple Pay/Google Pay — Section 9 of the requirements doc. Both
        // are no-ops on a platform/device that doesn't support them (an
        // Android device simply never shows the Apple Pay button, and
        // vice versa), so it's safe to pass both unconditionally rather
        // than branching on Platform.OS.
        applePay: { merchantCountryCode: "US" },
        googlePay: { merchantCountryCode: "US", testEnv: true },
      });
      if (initError) throw new Error(initError.message);

      const { error: presentError } = await presentPaymentSheet();
      if (presentError) {
        if (presentError.code !== "Canceled") setError(presentError.message);
        return;
      }
      Alert.alert("Package purchased", `${pkg.sessionsIncluded} sessions added to your account.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBuyingId(null);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Packages</Text>
      {error && <Text style={{ color: "crimson", marginBottom: 8 }}>{error}</Text>}
      <FlatList
        data={packages}
        keyExtractor={(p) => p.id}
        ListEmptyComponent={<Text>No packages available yet.</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{item.name}</Text>
            <Text style={styles.cardSubtitle}>
              {item.sessionsIncluded} sessions · ${item.price.toFixed(2)} · valid {item.validityDays} days
            </Text>
            <TouchableOpacity style={styles.buyButton} onPress={() => buy(item)} disabled={buyingId === item.id}>
              {buyingId === item.id ? <ActivityIndicator /> : <Text style={{ textAlign: "center" }}>Buy</Text>}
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
