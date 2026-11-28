import { Link, useFocusEffect } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Dimensions, FlatList, Pressable, StyleSheet, Text, View, type ViewToken } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { API_BASE, api, type FeedItem, type Me } from "@/api";
import { color, radius } from "@/theme";

const { height } = Dimensions.get("window");

/** Vertical video feed (For You). Only the visible item plays; sponsored items are labelled like on the web. */
export default function Feed() {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<Me | null>(null);
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [active, setActive] = useState(0);

  useFocusEffect(useCallback(() => {
    api<{ user: Me }>("/me").then((r) => setMe(r.user)).catch(() => setMe(null));
    api<{ data: FeedItem[] }>("/feed?tab=for_you&limit=10").then((r) => setItems(r.data)).catch(() => setItems([]));
  }, []));

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    if (viewableItems[0]?.index != null) setActive(viewableItems[0].index);
  }).current;

  if (!items) return <View style={[s.center, { paddingTop: insets.top }]}><ActivityIndicator color={color.volt} /></View>;
  return (
    <View style={s.screen}>
      <FlatList
        data={items} keyExtractor={(v) => v.id} pagingEnabled showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => <Slide v={item} playing={index === active} />}
        onViewableItemsChanged={onViewable} viewabilityConfig={{ itemVisiblePercentThreshold: 80 }}
        ListEmptyComponent={<View style={s.center}><Text style={s.muted}>Nothing to show yet.</Text></View>}
      />
      <View style={[s.top, { paddingTop: insets.top + 8 }]}>
        <Text style={s.brand}>VYBE</Text>
        {me ? (
          <Link href="/rewards" asChild><Pressable style={s.chip} accessibilityRole="button"><Text style={s.chipText}>My rewards</Text></Pressable></Link>
        ) : (
          <Link href="/login" asChild><Pressable style={[s.chip, s.chipPrimary]} accessibilityRole="button"><Text style={[s.chipText, { color: color.ink950 }]}>Log in</Text></Pressable></Link>
        )}
      </View>
    </View>
  );
}

function Slide({ v, playing }: { v: FeedItem; playing: boolean }) {
  const player = useVideoPlayer(v.playbackUrl ? `${API_BASE}${v.playbackUrl}` : null, (p) => { p.loop = true; p.muted = true; });
  if (playing) player.play(); else player.pause();
  return (
    <View style={{ height, backgroundColor: "#000" }}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} accessibilityLabel={v.caption || "Video"} />
      <View style={s.overlay}>
        {v.sponsored && <Text style={s.sponsored}>{v.sponsored.label}</Text>}
        <Text style={s.author}>{v.business?.name ?? `@${v.creator.handle}`}</Text>
        <Text style={s.caption} numberOfLines={3}>{v.caption}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.ink950 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.ink950 },
  muted: { color: color.ink400 },
  top: { position: "absolute", left: 0, right: 0, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brand: { color: color.white, fontWeight: "800", fontSize: 20 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: "rgba(0,0,0,0.45)" },
  chipPrimary: { backgroundColor: color.volt },
  chipText: { color: color.white, fontWeight: "600" },
  overlay: { position: "absolute", left: 16, right: 16, bottom: 48, gap: 6 },
  sponsored: { alignSelf: "flex-start", backgroundColor: color.gold, color: color.ink950, fontWeight: "800", fontSize: 11, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, overflow: "hidden" },
  author: { color: color.white, fontWeight: "700", fontSize: 16 },
  caption: { color: color.white, fontSize: 15 },
});
