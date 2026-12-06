// The Map card: places and countries from the logged locations, and the flags of the countries
// (up to five) where the progress bar sits on Together.
import { Text, StyleSheet } from "react-native";
import { MapPin } from "lucide-react-native";
import { useMemo } from "react";
import { colors } from "../theme/colors";
import { countryFlag } from "../lib/countryFlag";
import TabCard from "./TabCard";

interface Located {
  location_label?: string | null;
  location_country?: string | null;
}

export default function MapCard({ activities }: { activities: Located[] }) {
  const { places, countries } = useMemo(() => {
    const placeSet = new Set<string>();
    const countryCount = new Map<string, number>();
    for (const a of activities) {
      if (a.location_label) placeSet.add(a.location_label.trim().toLowerCase());
      const cc = a.location_country?.trim().toUpperCase();
      if (cc) countryCount.set(cc, (countryCount.get(cc) ?? 0) + 1);
    }
    const ordered = [...countryCount.entries()].sort((a, b) => b[1] - a[1]).map(([cc]) => cc);
    return { places: placeSet.size, countries: ordered };
  }, [activities]);

  const MAX_FLAGS = 10;
  const flags = countries.slice(0, MAX_FLAGS).map((cc) => countryFlag(cc)).filter(Boolean).join("  ");
  const extra = countries.length - MAX_FLAGS;

  return (
    <TabCard icon={MapPin} footer={
        <Text style={styles.flags} numberOfLines={1}>
          {flags}
          {extra > 0 ? <Text style={styles.more}>{"   +" + extra}</Text> : null}
        </Text>
      }>
      <Text style={styles.title} numberOfLines={1}>
        Around the world
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {places} {places === 1 ? "place" : "places"}
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {countries.length} {countries.length === 1 ? "country" : "countries"}
      </Text>
    </TabCard>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: "700", color: colors.foreground, letterSpacing: -0.3 },
  sub: { fontSize: 14, color: colors.mutedForeground, marginTop: 1 },
  flags: { fontSize: 15, lineHeight: 16 },
  more: { fontSize: 13, fontWeight: "600", color: colors.mutedForeground },
});
