import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { API_BASE, api, ApiError, type Reward } from "@/api";
import { color, radius } from "@/theme";

/** Rewards wallet (read-only in the kickoff): status labels match the web's verified-evidence labels. Claiming opens the web flow. */
export default function Rewards() {
  const [data, setData] = useState<Reward[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ data: Reward[] }>("/me/rewards").then((r) => setData(r.data)).catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load rewards"));
  }, []);
  if (error) return <View style={s.center}><Text style={s.muted}>{error}</Text></View>;
  if (!data) return <View style={s.center}><ActivityIndicator color={color.volt} /></View>;
  return (
    <FlatList
      style={s.screen} contentContainerStyle={{ padding: 16, gap: 12 }} data={data} keyExtractor={(r) => r.id}
      ListEmptyComponent={<Text style={s.muted}>Nothing won yet — enter a competition to get started.</Text>}
      renderItem={({ item }) => (
        <View style={s.card}>
          <Text style={s.label}>{item.label}</Text>
          <Text style={s.title}>{item.prize?.title ?? item.reward?.title}</Text>
          <Text style={s.muted}>{item.competition.title} · {item.business.name}</Text>
          {item.status === "claim_pending" && (
            <Pressable style={s.button} onPress={() => Linking.openURL(`${API_BASE}/me/rewards`)} accessibilityRole="link">
              <Text style={s.buttonText}>Claim on the web</Text>
            </Pressable>
          )}
        </View>
      )}
    />
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.ink950 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.ink950, padding: 24 },
  card: { backgroundColor: color.ink800, borderRadius: radius.lg, padding: 16, gap: 4 },
  label: { color: color.volt, fontWeight: "700", fontSize: 12 },
  title: { color: color.white, fontWeight: "700", fontSize: 17 },
  muted: { color: color.ink400, fontSize: 14 },
  button: { marginTop: 10, alignSelf: "flex-start", backgroundColor: color.gold, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 8 },
  buttonText: { color: color.ink950, fontWeight: "700" },
});
