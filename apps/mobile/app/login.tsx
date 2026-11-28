import { loginSchema } from "@vybe/domain";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api, ApiError } from "@/api";
import { color, radius } from "@/theme";

/** Email + password, then (if enabled) the authenticator code — same flow and rules as the web app. */
export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    if (!challenge) {
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check your details"); return; }
    }
    setBusy(true);
    try {
      if (challenge) await api("/auth/mfa", { method: "POST", body: { challenge, code } });
      else {
        const r = await api<{ mfaRequired?: boolean; challenge?: string }>("/auth/login", { method: "POST", body: { email, password } });
        if (r.mfaRequired && r.challenge) { setChallenge(r.challenge); return; }
      }
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't log in");
    } finally { setBusy(false); }
  }

  return (
    <View style={s.screen}>
      {challenge ? (
        <>
          <Text style={s.help}>Enter the 6-digit code from your authenticator app.</Text>
          <TextInput style={[s.input, s.code]} value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoFocus maxLength={9} accessibilityLabel="Verification code" />
        </>
      ) : (
        <>
          <TextInput style={s.input} value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={color.ink400} autoCapitalize="none" keyboardType="email-address" textContentType="emailAddress" accessibilityLabel="Email" />
          <TextInput style={s.input} value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={color.ink400} secureTextEntry textContentType="password" accessibilityLabel="Password" />
        </>
      )}
      {error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable style={s.button} onPress={submit} disabled={busy} accessibilityRole="button">
        {busy ? <ActivityIndicator color={color.ink950} /> : <Text style={s.buttonText}>{challenge ? "Verify" : "Log in"}</Text>}
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, padding: 24, gap: 14, backgroundColor: color.ink950 },
  input: { height: 52, borderRadius: radius.md, paddingHorizontal: 16, color: color.white, backgroundColor: color.ink800, fontSize: 16 },
  code: { textAlign: "center", fontSize: 22, letterSpacing: 8 },
  help: { color: color.ink300, fontSize: 15 },
  error: { color: "#ff8a8f", fontSize: 14 },
  button: { height: 52, borderRadius: radius.pill, backgroundColor: color.volt, alignItems: "center", justifyContent: "center", marginTop: 6 },
  buttonText: { color: color.ink950, fontWeight: "700", fontSize: 16 },
});
