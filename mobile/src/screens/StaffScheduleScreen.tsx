import { useEffect, useMemo, useState } from "react";
import { View, Text, FlatList, StyleSheet, TouchableOpacity, TextInput, Alert } from "react-native";
import firestore from "@react-native-firebase/firestore";
import auth from "@react-native-firebase/auth";
import functions from "@react-native-firebase/functions";
import type { FirebaseFirestoreTypes } from "@react-native-firebase/firestore";

interface Appointment {
  id: string;
  tenantId: string;
  startTime: FirebaseFirestoreTypes.Timestamp;
  customerId: string;
  status: string;
  staffNotes?: string;
}

interface Ticket {
  id: string;
  total?: number;
  amount?: number;
}

/**
 * Staff "today's schedule" screen — Section 6.1 of the requirements doc.
 * Real-time via Firestore's onSnapshot, scoped to the signed-in staff
 * member's own appointments. Now includes the full appointment lifecycle
 * (start/finish), per-visit notes, a clock-in/out control, and a same-day
 * earnings estimate based on the staff member's commission rate.
 */
export default function StaffScheduleScreen() {
  const uid = auth().currentUser?.uid;
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [clockedIn, setClockedIn] = useState<boolean | null>(null);
  const [shiftBusy, setShiftBusy] = useState(false);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [todayEarnings, setTodayEarnings] = useState<number | null>(null);

  useEffect(() => {
    if (!uid) return;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const unsub = firestore()
      .collection("appointments")
      .where("staffId", "==", uid)
      .where("startTime", ">=", todayStart)
      .orderBy("startTime", "asc")
      .onSnapshot((snap) => {
        const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as Appointment[];
        setAppointments(docs);
        if (docs[0]?.tenantId) setTenantId(docs[0].tenantId);
      });
    return unsub;
  }, [uid]);

  // Clocked-in status: is there an open shift (clockOutAt == null) for this staff member?
  useEffect(() => {
    if (!uid || !tenantId) return;
    const unsub = firestore()
      .collection("staffShifts")
      .where("tenantId", "==", tenantId)
      .where("staffId", "==", uid)
      .where("clockOutAt", "==", null)
      .onSnapshot((snap) => setClockedIn(!snap.empty));
    return unsub;
  }, [uid, tenantId]);

  // Same-day earnings estimate: sum of today's tickets assigned to this
  // staff member × their commission rate. Bounded to today's tickets only,
  // so this stays cheap without needing a server-side aggregate function.
  useEffect(() => {
    if (!uid || !tenantId) return;
    (async () => {
      const staffSnap = await firestore().collection("tenants").doc(tenantId).collection("staff").doc(uid).get();
      const commissionPercent = staffSnap.data()?.commissionPercent ?? 0;

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const ticketsSnap = await firestore()
        .collection("payments")
        .where("tenantId", "==", tenantId)
        .where("staffId", "==", uid)
        .where("createdAt", ">=", todayStart)
        .get();
      const tickets = ticketsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as Ticket[];
      const revenue = tickets.reduce((sum, t) => sum + (t.total ?? (t.amount ? t.amount / 100 : 0)), 0);
      setTodayEarnings(revenue * (commissionPercent / 100));
    })();
  }, [uid, tenantId, appointments.length]);

  async function toggleClock() {
    if (!tenantId) {
      Alert.alert("No shift today", "Clock in/out needs at least one appointment today to know your salon.");
      return;
    }
    setShiftBusy(true);
    try {
      await functions().httpsCallable(clockedIn ? "clockOut" : "clockIn")({ tenantId });
    } catch (err: any) {
      Alert.alert("Error", err.message);
    } finally {
      setShiftBusy(false);
    }
  }

  async function start(appointmentId: string) {
    try {
      await functions().httpsCallable("startAppointment")({ appointmentId });
    } catch (err: any) {
      Alert.alert("Error", err.message);
    }
  }

  async function finish(appointmentId: string) {
    try {
      await functions().httpsCallable("finishAppointment")({ appointmentId });
    } catch (err: any) {
      Alert.alert("Error", err.message);
    }
  }

  async function saveNotes(appointmentId: string, notes: string) {
    try {
      await functions().httpsCallable("addAppointmentNotes")({ appointmentId, notes });
    } catch (err: any) {
      Alert.alert("Error", err.message);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Today's schedule</Text>
        <TouchableOpacity
          style={[styles.clockButton, clockedIn ? styles.clockOutButton : styles.clockInButton]}
          onPress={toggleClock}
          disabled={shiftBusy || clockedIn === null}
        >
          <Text style={styles.clockButtonText}>
            {clockedIn === null ? "…" : clockedIn ? "Clock out" : "Clock in"}
          </Text>
        </TouchableOpacity>
      </View>

      {todayEarnings !== null && (
        <Text style={styles.earnings}>Today's estimated earnings: ${todayEarnings.toFixed(2)}</Text>
      )}

      <FlatList
        data={appointments}
        keyExtractor={(a) => a.id}
        renderItem={({ item }) => <AppointmentRow appointment={item} onStart={start} onFinish={finish} onSaveNotes={saveNotes} />}
        ListEmptyComponent={<Text>No appointments today.</Text>}
      />
    </View>
  );
}

function AppointmentRow({
  appointment,
  onStart,
  onFinish,
  onSaveNotes,
}: {
  appointment: Appointment;
  onStart: (id: string) => void;
  onFinish: (id: string) => void;
  onSaveNotes: (id: string, notes: string) => void;
}) {
  const [notes, setNotes] = useState(appointment.staffNotes ?? "");

  const timeLabel = useMemo(
    () => appointment.startTime.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    [appointment.startTime]
  );

  return (
    <View style={styles.row}>
      <View style={styles.rowHeader}>
        <Text style={styles.time}>{timeLabel}</Text>
        <Text style={styles.status}>{appointment.status}</Text>
      </View>

      <View style={styles.actionsRow}>
        {appointment.status === "confirmed" && (
          <TouchableOpacity style={styles.actionButton} onPress={() => onStart(appointment.id)}>
            <Text style={styles.actionButtonText}>Start</Text>
          </TouchableOpacity>
        )}
        {(appointment.status === "in_progress" || appointment.status === "confirmed") && (
          <TouchableOpacity style={styles.actionButton} onPress={() => onFinish(appointment.id)}>
            <Text style={styles.actionButtonText}>Finish</Text>
          </TouchableOpacity>
        )}
      </View>

      <TextInput
        style={styles.notesInput}
        placeholder="Visit notes (products used, preferences…)"
        value={notes}
        onChangeText={setNotes}
        onBlur={() => onSaveNotes(appointment.id, notes)}
        multiline
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  title: { fontSize: 20, fontWeight: "600" },
  clockButton: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8 },
  clockInButton: { backgroundColor: "#16a34a" },
  clockOutButton: { backgroundColor: "#dc2626" },
  clockButtonText: { color: "#fff", fontWeight: "600" },
  earnings: { marginBottom: 12, color: "#444" },
  row: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  rowHeader: { flexDirection: "row", justifyContent: "space-between" },
  time: { fontWeight: "600" },
  status: { color: "#666" },
  actionsRow: { flexDirection: "row", gap: 8, marginTop: 6 },
  actionButton: {
    backgroundColor: "#111",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    marginRight: 8,
  },
  actionButtonText: { color: "#fff", fontWeight: "600", fontSize: 12 },
  notesInput: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 6,
    padding: 8,
    minHeight: 40,
  },
});
