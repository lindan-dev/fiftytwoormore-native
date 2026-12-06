// Black bottom bar with the four places of the app (v1.1): Together (the calendar), Map,
// Insights and Us (profile). It replaces the Log/Stats/Map toggle that used to sit inside the
// home screen.
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Flame, MapPin, BarChart3, Heart } from "lucide-react-native";
import { colors } from "../theme/colors";

export type TabKey = "together" | "map" | "insights" | "us";

const TABS: { key: TabKey; label: string; Icon: typeof Heart }[] = [
  { key: "together", label: "Together", Icon: Flame },
  { key: "map", label: "Map", Icon: MapPin },
  { key: "insights", label: "Insights", Icon: BarChart3 },
  { key: "us", label: "Us", Icon: Heart },
];

export default function BottomBar({ active, onChange }: { active: TabKey; onChange: (t: TabKey) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {TABS.map(({ key, label, Icon }) => {
        const on = active === key;
        return (
          <Pressable
            key={key}
            style={styles.tab}
            onPress={() => onChange(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={label}
          >
            <Icon size={22} color={on ? "#fff" : "#9A8F8B"} strokeWidth={on ? 2.4 : 2} />
            <Text style={[styles.label, on && styles.labelOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", backgroundColor: colors.foreground, paddingTop: 10 },
  tab: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 2 },
  label: { fontSize: 11, fontWeight: "600", color: "#9A8F8B" },
  labelOn: { color: "#fff" },
});
