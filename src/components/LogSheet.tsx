// The one panel for logging a moment and for editing one (v1.1). It slides up from the bottom
// over the screen it was opened from. Closes by dragging the grabber/title down or tapping the
// dimmed area; there is no Cancel button. The primary button stays disabled until an emoji is
// chosen. The same sheet is used for "Log" and "Edit" (edit is prefilled, button says
// "Save changes").
import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  TextInput,
  ScrollView,
  Animated,
  PanResponder,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import EmojiSelector from "./EmojiSelector";
import DateTimeField from "./DateTimeField";
import LocationPicker, { LocationValue } from "./LocationPicker";
import { colors, radius, spacing } from "../theme/colors";

export interface LogSheetInitial {
  date: Date;
  emoji: string;
  notes: string;
  location: LocationValue | null;
}

interface LogSheetProps {
  visible: boolean;
  mode: "log" | "edit";
  initial: LogSheetInitial;
  onSubmit: (date: Date, emoji: string, notes: string, location: LocationValue | null) => void;
  onClose: () => void;
}

export default function LogSheet({ visible, mode, initial, onSubmit, onClose }: LogSheetProps) {
  const [date, setDate] = useState(initial.date);
  const [emoji, setEmoji] = useState(initial.emoji);
  const [notes, setNotes] = useState(initial.notes);
  const [location, setLocation] = useState<LocationValue | null>(initial.location);
  const dragY = useRef(new Animated.Value(0)).current;

  // Every time the sheet opens it starts from what it was opened with.
  useEffect(() => {
    if (visible) {
      setDate(initial.date);
      setEmoji(initial.emoji);
      setNotes(initial.notes);
      setLocation(initial.location);
      dragY.setValue(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Drag-to-close only on the grabber and title, so the emoji grid can scroll on its own.
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => {
        if (g.dy > 0) dragY.setValue(g.dy);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 90 || g.vy > 1) closeRef.current();
        else Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  const submit = () => {
    if (!emoji) return;
    onSubmit(date, emoji, notes.trim(), location);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
        <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Pressable style={styles.dim} onPress={onClose} accessibilityLabel="Close" />
          <Animated.View style={[styles.sheet, { transform: [{ translateY: dragY }] }]}>
            <View {...pan.panHandlers} style={styles.dragArea}>
              <View style={styles.grabber} />
              <Text style={styles.title}>{mode === "edit" ? "Edit moment" : "Log a moment"}</Text>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.body}
            >
              <DateTimeField value={date} onChange={setDate} maximumDate={new Date()} />

              <EmojiSelector selectedEmoji={emoji} onSelect={setEmoji} />

              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Add a note (optional)"
                maxLength={200}
                style={styles.input}
                placeholderTextColor={colors.mutedForeground}
              />

              <LocationPicker value={location} onChange={setLocation} />

              <Pressable
                onPress={submit}
                disabled={!emoji}
                accessibilityRole="button"
                style={[styles.cta, !emoji && styles.ctaDisabled]}
              >
                <Text style={styles.ctaText}>{mode === "edit" ? "Save changes" : "Log"}</Text>
              </Pressable>
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(44,34,33,0.45)" },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "92%",
    paddingBottom: 28,
  },
  dragArea: { alignItems: "center", paddingTop: 10, paddingBottom: spacing.sm },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: spacing.sm },
  title: { fontSize: 18, fontWeight: "700", color: colors.foreground },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  input: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.foreground,
  },
  cta: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 15,
    alignItems: "center",
  },
  ctaDisabled: { opacity: 0.4 },
  ctaText: { color: colors.primaryForeground, fontSize: 16, fontWeight: "700" },
});
