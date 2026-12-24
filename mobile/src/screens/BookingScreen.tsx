import { useEffect, useMemo, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import functions from "@react-native-firebase/functions";
import firestore from "@react-native-firebase/firestore";

interface Service {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  eligibleStaff: string[];
}

interface Staff {
  id: string;
  name: string;
}

/**
 * Customer booking flow, mobile (iOS + Android, shared code) — mirrors the
 * web BookingPage so both clients call the exact same Cloud Functions
 * (Section 8/5.3 of the requirements doc: one booking engine, every client
 * is a thin wrapper around it). Services/stylists are read live from
 * Firestore rather than typed in by id.
 */
export default function BookingScreen({ route, navigation }: any) {
  const { tenantId, staffId: preselectedStaffId } = route.params ?? { tenantId: "demo-tenant" };
  const [services, setServices] = useState<Service[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  // "Book again" from MyBookingsScreen passes the previous stylist in via
  // route.params (Section 18's "rebooking prompt"); otherwise falls back to
  // "any available" same as a fresh booking.
  const [staffId, setStaffId] = useState(preselectedStaffId ?? "any");
  const [dateIso] = useState(new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<string[]>([]);
  const [slotsLoaded, setSlotsLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const [recurringResult, setRecurringResult] = useState<{ booked: number; failed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<"weekly" | "biweekly" | "monthly">("weekly");
  const [occurrences, setOccurrences] = useState(4);
  const [waitlistStatus, setWaitlistStatus] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [serviceSnap, staffSnap] = await Promise.all([
        firestore().collection("tenants").doc(tenantId).collection("services").get(),
        firestore().collection("tenants").doc(tenantId).collection("staff").get(),
      ]);
      setServices(serviceSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      setStaffList(staffSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    })();
  }, [tenantId]);

  const eligibleStaff = useMemo(() => {
    if (selectedServiceIds.length === 0) return staffList;
    const selected = services.filter((s) => selectedServiceIds.includes(s.id));
    return staffList.filter((member) => selected.every((s) => s.eligibleStaff?.includes(member.id)));
  }, [staffList, services, selectedServiceIds]);

  function toggleService(id: string) {
    setSelectedServiceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function loadSlots() {
    if (!selectedServiceIds.length) return;
    setLoading(true);
    setError(null);
    setWaitlistStatus(null);
    try {
      const result = await functions().httpsCallable("getAvailability")({
        tenantId,
        staffId,
        dateIso,
        serviceIds: selectedServiceIds,
      });
      setSlots((result.data as any).slots);
      setSlotsLoaded(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function book(startTimeIso: string) {
    setLoading(true);
    setError(null);
    try {
      if (repeat) {
        const result = await functions().httpsCallable("createRecurringAppointments")({
          tenantId,
          branchId: "main",
          staffId,
          serviceIds: selectedServiceIds,
          startTimeIso,
          frequency,
          occurrences,
        });
        const data = result.data as { booked: Array<{ appointmentId: string }>; failed: string[] };
        setRecurringResult({ booked: data.booked.length, failed: data.failed.length });
      } else {
        const result = await functions().httpsCallable("createAppointment")({
          tenantId,
          branchId: "main",
          staffId,
          serviceIds: selectedServiceIds,
          startTimeIso,
        });
        setConfirmedId((result.data as any).appointmentId);
      }
    } catch (e: any) {
      setError(e.message ?? "That slot was just taken — pick another time.");
    } finally {
      setLoading(false);
    }
  }

  async function joinWaitlist() {
    setWaitlistStatus(null);
    try {
      await functions().httpsCallable("joinWaitlist")({
        tenantId,
        branchId: "main",
        staffId,
        serviceIds: selectedServiceIds,
        desiredDateIso: dateIso,
      });
      setWaitlistStatus("You're on the waitlist — we'll notify you if a spot opens up.");
    } catch (e: any) {
      setWaitlistStatus(e.message);
    }
  }

  if (recurringResult) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Series booked</Text>
        <Text>
          {recurringResult.booked} appointment{recurringResult.booked === 1 ? "" : "s"} held
          {recurringResult.failed > 0 ? `, ${recurringResult.failed} date(s) weren't available` : ""}.
        </Text>
        <TouchableOpacity style={styles.findButton} onPress={() => navigation.navigate("MyBookings")}>
          <Text style={{ textAlign: "center" }}>Go to My Bookings to pay</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (confirmedId) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Booking held</Text>
        <Text>Appointment ID: {confirmedId}</Text>
        <Text style={{ marginTop: 8 }}>Pay now from My Bookings to confirm your slot.</Text>
        <TouchableOpacity style={styles.findButton} onPress={() => navigation.navigate("MyBookings")}>
          <Text style={{ textAlign: "center" }}>Go to My Bookings</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Book an appointment</Text>

      <View style={styles.navLinks}>
        <TouchableOpacity onPress={() => navigation.navigate("Packages", { tenantId })}>
          <Text style={styles.navLink}>Packages</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate("Memberships", { tenantId })}>
          <Text style={styles.navLink}>Memberships</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate("GiftCards", { tenantId })}>
          <Text style={styles.navLink}>Gift cards</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate("MyBookings")}>
          <Text style={styles.navLink}>My bookings</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.sectionLabel}>Services</Text>
      <FlatList
        data={services}
        keyExtractor={(s) => s.id}
        renderItem={({ item }) => {
          const selected = selectedServiceIds.includes(item.id);
          return (
            <TouchableOpacity style={[styles.row, selected && styles.rowSelected]} onPress={() => toggleService(item.id)}>
              <Text>{item.name} ({item.durationMinutes} min)</Text>
              <Text>{item.price}</Text>
            </TouchableOpacity>
          );
        }}
      />

      <Text style={styles.sectionLabel}>Stylist</Text>
      <FlatList
        horizontal
        data={[{ id: "any", name: "Any available" }, ...eligibleStaff]}
        keyExtractor={(s) => s.id}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.staffChip, staffId === item.id && styles.staffChipSelected]}
            onPress={() => setStaffId(item.id)}
          >
            <Text>{item.name}</Text>
          </TouchableOpacity>
        )}
      />

      <TouchableOpacity
        style={styles.repeatRow}
        onPress={() => setRepeat((r) => !r)}
      >
        <View style={[styles.checkbox, repeat && styles.checkboxChecked]} />
        <Text>Repeat this booking</Text>
      </TouchableOpacity>
      {repeat && (
        <View style={styles.repeatOptionsRow}>
          <FlatList
            horizontal
            data={[
              { key: "weekly", label: "Weekly" },
              { key: "biweekly", label: "Every 2 weeks" },
              { key: "monthly", label: "Monthly" },
            ]}
            keyExtractor={(f) => f.key}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[styles.staffChip, frequency === item.key && styles.staffChipSelected]}
                onPress={() => setFrequency(item.key as any)}
              >
                <Text>{item.label}</Text>
              </TouchableOpacity>
            )}
          />
          <View style={styles.occurrencesRow}>
            <TouchableOpacity onPress={() => setOccurrences((n) => Math.max(2, n - 1))}>
              <Text style={styles.stepperButton}>–</Text>
            </TouchableOpacity>
            <Text style={{ marginHorizontal: 10 }}>{occurrences} times</Text>
            <TouchableOpacity onPress={() => setOccurrences((n) => Math.min(26, n + 1))}>
              <Text style={styles.stepperButton}>+</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <TouchableOpacity style={styles.findButton} onPress={loadSlots} disabled={selectedServiceIds.length === 0}>
        <Text style={{ textAlign: "center" }}>Find times</Text>
      </TouchableOpacity>

      {loading && <ActivityIndicator />}
      {error && <Text style={{ color: "crimson" }}>{error}</Text>}

      <FlatList
        data={slots}
        keyExtractor={(s) => s}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.slot} onPress={() => book(item)}>
            <Text>{new Date(item).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
          </TouchableOpacity>
        )}
      />

      {slotsLoaded && slots.length === 0 && !loading && (
        <View>
          <Text style={{ marginBottom: 8 }}>No open times that day.</Text>
          <TouchableOpacity style={styles.findButton} onPress={joinWaitlist}>
            <Text style={{ textAlign: "center" }}>Join waitlist for this day</Text>
          </TouchableOpacity>
        </View>
      )}
      {waitlistStatus && <Text style={{ marginTop: 8 }}>{waitlistStatus}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  title: { fontSize: 20, fontWeight: "600", marginBottom: 12 },
  sectionLabel: { fontWeight: "600", marginTop: 12, marginBottom: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", padding: 10, borderBottomWidth: 1, borderBottomColor: "#eee" },
  rowSelected: { backgroundColor: "#eef6ff" },
  staffChip: { padding: 10, borderWidth: 1, borderColor: "#ccc", borderRadius: 20, marginRight: 8 },
  staffChipSelected: { backgroundColor: "#eef6ff", borderColor: "#3b82f6" },
  findButton: { padding: 12, backgroundColor: "#f3f4f6", borderRadius: 8, marginVertical: 12 },
  slot: { padding: 12, borderWidth: 1, borderColor: "#ccc", borderRadius: 8, marginBottom: 8 },
  navLinks: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 12 },
  navLink: { color: "#3b82f6", fontWeight: "600" },
  repeatRow: { flexDirection: "row", alignItems: "center", marginTop: 8 },
  checkbox: { width: 18, height: 18, borderWidth: 1, borderColor: "#999", borderRadius: 4, marginRight: 8 },
  checkboxChecked: { backgroundColor: "#3b82f6", borderColor: "#3b82f6" },
  repeatOptionsRow: { marginTop: 8 },
  occurrencesRow: { flexDirection: "row", alignItems: "center", marginTop: 8 },
  stepperButton: { fontSize: 18, paddingHorizontal: 12, paddingVertical: 4, borderWidth: 1, borderColor: "#ccc", borderRadius: 6 },
});
