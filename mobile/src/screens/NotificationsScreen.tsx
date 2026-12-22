import { useEffect, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from "react-native";
import firestore, { FirebaseFirestoreTypes } from "@react-native-firebase/firestore";
import auth from "@react-native-firebase/auth";

interface NotificationEntry {
  id: string;
  type?: string;
  subject?: string;
  message?: string;
  read?: boolean;
  createdAt?: FirebaseFirestoreTypes.Timestamp;
}

/**
 * In-app notification center, mobile — mirrors
 * web/src/pages/NotificationsPage.tsx. Section 11 of the requirements doc:
 * every channel (push/SMS/email/WhatsApp) already writes to the same
 * `notifications/{id}` collection, so this is a read + mark-read UI over
 * data that already exists.
 */
export default function NotificationsScreen() {
  const [entries, setEntries] = useState<NotificationEntry[]>([]);
  const uid = auth().currentUser?.uid;

  useEffect(() => {
    if (!uid) return;
    return firestore()
      .collection("notifications")
      .where("userId", "==", uid)
      .orderBy("createdAt", "desc")
      .limit(100)
      .onSnapshot((snap) => {
        setEntries(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      });
  }, [uid]);

  const markRead = (id: string) => firestore().collection("notifications").doc(id).update({ read: true });
  const unreadCount = entries.filter((e) => !e.read).length;

  return (
    <View style={styles.container}>
      {unreadCount > 0 && <Text style={styles.unreadBanner}>{unreadCount} unread</Text>}
      <FlatList
        data={entries}
        keyExtractor={(e) => e.id}
        ListEmptyComponent={<Text style={styles.empty}>You're all caught up.</Text>}
        renderItem={({ item }) => (
          <TouchableOpacity
            disabled={!!item.read}
            onPress={() => markRead(item.id)}
            style={[styles.row, !item.read && styles.unreadRow]}
          >
            <Text style={[styles.subject, !item.read && styles.unreadText]}>
              {item.subject ?? item.type ?? "Update"}
            </Text>
            <Text style={styles.message}>{item.message}</Text>
            <Text style={styles.time}>{item.createdAt?.toDate().toLocaleString() ?? "…"}</Text>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  unreadBanner: { color: "#b00", marginBottom: 8, fontWeight: "600" },
  empty: { color: "#666", marginTop: 24, textAlign: "center" },
  row: { padding: 12, borderRadius: 8, borderWidth: 1, borderColor: "#eee", backgroundColor: "#f7f7f7", marginBottom: 8 },
  unreadRow: { backgroundColor: "#eef3ff" },
  subject: { fontWeight: "400" },
  unreadText: { fontWeight: "700" },
  message: { fontSize: 14, color: "#444", marginTop: 2 },
  time: { fontSize: 12, color: "#999", marginTop: 4 },
});
