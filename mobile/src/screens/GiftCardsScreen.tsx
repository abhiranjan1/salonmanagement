import { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from "react-native";
import functions from "@react-native-firebase/functions";
import auth from "@react-native-firebase/auth";
import { useStripe } from "@stripe/stripe-react-native";

const PRESET_AMOUNTS = [25, 50, 100, 150];

/**
 * Customer-facing gift card purchase, mobile — mirrors
 * `web/src/pages/BuyGiftCardPage.tsx`. Same PaymentSheet pattern as
 * `PackagesScreen.tsx`.
 */
export default function GiftCardsScreen({ route }: any) {
  const { tenantId } = route.params ?? { tenantId: "demo-tenant" };
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [amount, setAmount] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buy() {
    if (!auth().currentUser) {
      setError("Please sign in to buy a gift card.");
      return;
    }
    if (amount <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const result = await functions().httpsCallable("purchaseGiftCard")({ tenantId, amount });
      const { clientSecret } = result.data as { clientSecret: string };

      const { error: initError } = await initPaymentSheet({
        paymentIntentClientSecret: clientSecret,
        merchantDisplayName: "Salon",
      });
      if (initError) throw new Error(initError.message);

      const { error: presentError } = await presentPaymentSheet();
      if (presentError) {
        if (presentError.code !== "Canceled") setError(presentError.message);
        return;
      }
      Alert.alert("Gift card purchased", `$${amount.toFixed(2)} gift card is on its way.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Buy a gift card</Text>
      {error && <Text style={{ color: "crimson", marginBottom: 8 }}>{error}</Text>}
      <View style={styles.presetRow}>
        {PRESET_AMOUNTS.map((a) => (
          <TouchableOpacity
            key={a}
            style={[styles.presetChip, amount === a && styles.presetChipSelected]}
            onPress={() => setAmount(a)}
          >
            <Text style={amount === a ? { fontWeight: "700" } : undefined}>${a}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.label}>Custom amount</Text>
      <TextInput
        style={styles.input}
        keyboardType="numeric"
        value={String(amount)}
        onChangeText={(t) => setAmount(Number(t.replace(/[^0-9]/g, "")) || 0)}
      />
      <TouchableOpacity style={styles.buyButton} onPress={buy} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={{ textAlign: "center", color: "#fff" }}>Continue to payment</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  title: { fontSize: 20, fontWeight: "600", marginBottom: 16 },
  presetRow: { flexDirection: "row", gap: 8, marginBottom: 16 },
  presetChip: { paddingVertical: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: "#ccc", borderRadius: 20 },
  presetChipSelected: { backgroundColor: "#eef6ff", borderColor: "#3b82f6" },
  label: { fontWeight: "600", marginBottom: 6 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10, marginBottom: 16 },
  buyButton: { padding: 14, backgroundColor: "#111827", borderRadius: 8 },
});
