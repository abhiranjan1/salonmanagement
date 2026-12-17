import { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Platform } from "react-native";
import auth from "@react-native-firebase/auth";
import firestore from "@react-native-firebase/firestore";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { appleAuth } from "@invertase/react-native-apple-authentication";

/**
 * Sign up / sign in, mobile — Section 5.1 of the requirements doc. Google
 * Sign-In works on both platforms; Apple Sign-In only renders on iOS (it's
 * an Apple-only capability, and Apple requires it be offered whenever
 * another third-party sign-in option is, which Google here is — hence
 * showing it alongside Google rather than only email/password).
 *
 * Both native sign-in buttons need one-time native project configuration
 * this scaffold can't do for you, since it depends on credentials specific
 * to your own Apple/Google developer accounts:
 *  - Google: a `GoogleService-Info.plist` (iOS) / `google-services.json`
 *    (Android) from your Firebase project, and the iOS REVERSED_CLIENT_ID
 *    placeholder in app.json's google-signin plugin config.
 *  - Apple: "Sign in with Apple" capability enabled for your bundle ID in
 *    the Apple Developer portal (requires a paid Apple Developer account)
 *    and as a sign-in provider in Firebase Auth.
 * The code below is complete and correct for a properly configured
 * project — it just can't be exercised in this sandbox, which has neither
 * a connected Apple/Google developer account nor a physical/simulated
 * device to run the native build on.
 */
export default function LoginScreen({ navigation }: any) {
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // webClientId comes from the Firebase console (Google provider config) —
    // the OAuth client of type "Web application" in the same project.
    GoogleSignin.configure({ webClientId: "REPLACE_WITH_YOUR_FIREBASE_WEB_CLIENT_ID" });
  }, []);

  async function upsertCustomerDoc(uid: string, fallbackName: string, email: string | null) {
    await firestore().collection("customers").doc(uid).set(
      { name: fallbackName, email: email ?? null },
      { merge: true }
    );
  }

  async function submitEmailPassword() {
    setError(null);
    try {
      if (mode === "signup") {
        const cred = await auth().createUserWithEmailAndPassword(email, password);
        await upsertCustomerDoc(cred.user.uid, name || email, email);
      } else {
        await auth().signInWithEmailAndPassword(email, password);
      }
      navigation.replace("Book", { tenantId: "demo-tenant" });
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function signInWithGoogle() {
    setError(null);
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const response = await GoogleSignin.signIn();
      if (response.type !== "success" || !response.data.idToken) {
        throw new Error("Google Sign-In was cancelled.");
      }
      const credential = auth.GoogleAuthProvider.credential(response.data.idToken);
      const result = await auth().signInWithCredential(credential);
      await upsertCustomerDoc(
        result.user.uid,
        result.user.displayName ?? result.user.email ?? "Customer",
        result.user.email
      );
      navigation.replace("Book", { tenantId: "demo-tenant" });
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function signInWithApple() {
    setError(null);
    try {
      const appleAuthRequestResponse = await appleAuth.performRequest({
        requestedOperation: appleAuth.Operation.LOGIN,
        requestedScopes: [appleAuth.Scope.EMAIL, appleAuth.Scope.FULL_NAME],
      });
      if (!appleAuthRequestResponse.identityToken) {
        throw new Error("Apple Sign-In failed — no identity token returned.");
      }
      const { identityToken, nonce } = appleAuthRequestResponse;
      const credential = auth.AppleAuthProvider.credential(identityToken, nonce);
      const result = await auth().signInWithCredential(credential);
      const fallbackName = appleAuthRequestResponse.fullName?.givenName
        ? `${appleAuthRequestResponse.fullName.givenName} ${appleAuthRequestResponse.fullName.familyName ?? ""}`.trim()
        : result.user.email ?? "Customer";
      await upsertCustomerDoc(result.user.uid, fallbackName, result.user.email);
      navigation.replace("Book", { tenantId: "demo-tenant" });
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{mode === "signup" ? "Create your account" : "Sign in"}</Text>
      {mode === "signup" && (
        <TextInput style={styles.input} placeholder="Name" value={name} onChangeText={setName} />
      )}
      <TextInput style={styles.input} placeholder="Email" autoCapitalize="none" value={email} onChangeText={setEmail} />
      <TextInput style={styles.input} placeholder="Password" secureTextEntry value={password} onChangeText={setPassword} />
      {error && <Text style={{ color: "crimson" }}>{error}</Text>}
      <TouchableOpacity style={styles.button} onPress={submitEmailPassword}>
        <Text style={{ textAlign: "center", color: "#fff" }}>{mode === "signup" ? "Sign up" : "Sign in"}</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => setMode(mode === "signup" ? "signin" : "signup")}>
        <Text style={{ textAlign: "center", marginTop: 12 }}>
          {mode === "signup" ? "Already have an account? Sign in" : "New here? Sign up"}
        </Text>
      </TouchableOpacity>

      <View style={styles.divider} />

      <TouchableOpacity style={[styles.button, styles.googleButton]} onPress={signInWithGoogle}>
        <Text style={{ textAlign: "center", color: "#111" }}>Continue with Google</Text>
      </TouchableOpacity>

      {Platform.OS === "ios" && (
        <TouchableOpacity style={[styles.button, styles.appleButton]} onPress={signInWithApple}>
          <Text style={{ textAlign: "center", color: "#fff" }}> Continue with Apple</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, justifyContent: "center", backgroundColor: "#fff" },
  title: { fontSize: 22, fontWeight: "600", marginBottom: 16, textAlign: "center" },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10, marginBottom: 12 },
  button: { backgroundColor: "#111827", padding: 14, borderRadius: 8, marginTop: 8 },
  divider: { height: 1, backgroundColor: "#eee", marginVertical: 20 },
  googleButton: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#ccc" },
  appleButton: { backgroundColor: "#000" },
});
