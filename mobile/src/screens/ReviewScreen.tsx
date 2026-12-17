import { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from "react-native";
import functions from "@react-native-firebase/functions";

/** Post-visit review prompt — Section 5.5 of the requirements doc. */
export default function ReviewScreen({ route }: any) {
  const { appointmentId } = route.params ?? {};
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    try {
      await functions().httpsCallable("addReview")({ appointmentId, rating, text });
      setSubmitted(true);
    } catch (e: any) {
      setError(e.message);
    }
  }

  if (submitted) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Thanks for your feedback!</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>How was your visit?</Text>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((n) => (
          <TouchableOpacity key={n} onPress={() => setRating(n)}>
            <Text style={{ fontSize: 32, color: n <= rating ? "#f59e0b" : "#ddd" }}>★</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TextInput
        style={styles.input}
        placeholder="Tell us more (optional)"
        multiline
        value={text}
        onChangeText={setText}
      />
      {error && <Text style={{ color: "crimson" }}>{error}</Text>}
      <TouchableOpacity style={styles.submit} onPress={submit}>
        <Text style={{ textAlign: "center", color: "#fff" }}>Submit review</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  title: { fontSize: 20, fontWeight: "600", marginBottom: 16 },
  stars: { flexDirection: "row", gap: 8, marginBottom: 16 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10, minHeight: 100, marginBottom: 16 },
  submit: { backgroundColor: "#111827", padding: 14, borderRadius: 8 },
});
