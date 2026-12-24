import { useEffect, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from "react-native";
import firestore, { FirebaseFirestoreTypes } from "@react-native-firebase/firestore";
import functions from "@react-native-firebase/functions";
import auth from "@react-native-firebase/auth";
import { useStripe } from "@stripe/stripe-react-native";

interface Appointment {
  id: string;
  tenantId: string;
  staffId: string;
  serviceIds: string[];
  startTime: FirebaseFirestoreTypes.Timestamp;
  status: string;
}

/**
 * "My bookings", mobile — mirrors `web/src/pages/MyBookings.tsx`: see
 * upcoming/past appointments, pay now on one still held, cancel, or leave a
 * review (delegated to the existing `ReviewScreen`) once completed.
 */
export default function MyBookingsScreen({ navigation }: any) {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const uid = auth().currentUser?.uid;

  useEffect(() => {
    if (!uid) return;
    return firestore()
      .collection("appointments")
      .where("customerId", "==", uid)
      .orderBy("startTime", "desc")
      .onSnapshot((snap) => {
        setAppointments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    return firestore()
      .collection("reviews")
      .where("customerId", "==", uid)
      .onSnapshot((snap) => {
        setReviewed(new Set(snap.docs.map((d) => d.data().appointmentId)));
      });
  }, [uid]);

  async function payNow(appointment: Appointment) {
    setBusyId(appointment.id);
    try {
      const serviceSnaps = await Promise.all(
        appointment.serviceIds.map((id) =>
          firestore().collection("tenants").doc(appointment.tenantId).collection("services").doc(id).get()
        )
      );
      const total = serviceSnaps.reduce((sum, s) => sum + (s.data()?.price ?? 0), 0);
      const amountCents = Math.round(total * 100);

      const result = await functions().httpsCallable("createPaymentIntent")({
        appointmentId: appointment.id,
        amountCents,
        currency: "usd",
      });
      const { clientSecret } = result.data as { clientSecret: string };

      const { error: initError } = await initPaymentSheet({
        paymentIntentClientSecret: clientSecret,
        merchantDisplayName: "Salon",
        // Apple Pay/Google Pay — see PackagesScreen.tsx for why both are
        // passed unconditionally. Flip googlePay.testEnv to false (or
        // omit it) once you're on live Stripe keys.
        applePay: { merchantCountryCode: "US" },
        googlePay: { merchantCountryCode: "US", testEnv: true },
      });
      if (initError) throw new Error(initError.message);

      const { error: presentError } = await presentPaymentSheet();
      if (presentError) {
        if (presentError.code !== "Canceled") Alert.alert("Payment failed", presentError.message);
        return;
      }
      Alert.alert("Payment received", "Your appointment is confirmed.");
    } catch (e: any) {
      Alert.alert("Payment failed", e.message);
    } finally {
      setBusyId(null);
    }
  }

  async function cancel(appointment: Appointment) {
    Alert.alert("Cancel this appointment?", undefined, [
      { text: "Keep it", style: "cancel" },
      {
        text: "Cancel appointment",
        style: "destructive",
        onPress: async () => {
          setBusyId(appointment.id);
          try {
            await functions().httpsCallable("cancelAppointment")({ appointmentId: appointment.id });
          } catch (e: any) {
            Alert.alert("Couldn't cancel", e.message);
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  }

  if (!uid) {
    return (
      <View style={styles.container}>
        <Text>Sign in to see your bookings.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>My bookings</Text>
      <FlatList
        data={appointments}
        keyExtractor={(a) => a.id}
        ListEmptyComponent={<Text>No bookings yet.</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={{ fontWeight: "600" }}>{item.startTime.toDate().toLocaleString()}</Text>
              <Text>{item.status}</Text>
            </View>

            {busyId === item.id ? (
              <ActivityIndicator style={{ marginTop: 10 }} />
            ) : (
              <View style={styles.actions}>
                {item.status === "pending_payment" && (
                  <TouchableOpacity onPress={() => payNow(item)}>
                    <Text style={styles.link}>Pay now to confirm</Text>
                  </TouchableOpacity>
                )}
                {(item.status === "pending_payment" || item.status === "confirmed") && (
                  <TouchableOpacity onPress={() => cancel(item)}>
                    <Text style={[styles.link, { color: "crimson" }]}>Cancel</Text>
                  </TouchableOpacity>
                )}
                {item.status === "completed" && !reviewed.has(item.id) && (
                  <TouchableOpacity onPress={() => navigation.navigate("Review", { appointmentId: item.id })}>
                    <Text style={styles.link}>Leave a review</Text>
                  </TouchableOpacity>
                )}
                {item.status === "completed" && reviewed.has(item.id) && (
                  <Text style={{ color: "#666" }}>You've reviewed this visit.</Text>
                )}
                {item.status === "completed" && (
                  <TouchableOpacity
                    onPress={() => navigation.navigate("Book", { tenantId: item.tenantId, staffId: item.staffId })}
                  >
                    <Text style={styles.link}>Book again</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  title: { fontSize: 20, fontWeight: "600", marginBottom: 12 },
  card: { borderWidth: 1, borderColor: "#eee", borderRadius: 8, padding: 16, marginBottom: 12 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  actions: { flexDirection: "row", gap: 16, marginTop: 10 },
  link: { color: "#3b82f6", fontWeight: "600" },
});
