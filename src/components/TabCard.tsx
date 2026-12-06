// The card at the top of Together, Map and Insights (the same shape on all three so nothing
// jumps when you switch tab): an icon in a circle on the left and the tab's own content on the
// right. The height is fixed for that reason.
import { View, StyleSheet } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { colors } from "../theme/colors";

export const TAB_CARD_HEIGHT = 110;

export default function TabCard({
  icon: Icon,
  children,
  footer,
}: {
  icon: LucideIcon;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.iconCircle}>
          <Icon size={24} color={colors.foreground} />
        </View>
        <View style={styles.body}>{children}</View>
      </View>
      <View style={styles.footer}>{footer}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    height: TAB_CARD_HEIGHT,
    backgroundColor: "#fff",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    justifyContent: "space-between",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0 },
  footer: { height: 16, justifyContent: "center" },
});
