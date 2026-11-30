import { CircleCheck, CircleHelp, CircleMinus, CircleSlash, CircleX, TriangleAlert } from 'lucide-react-native';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { REFERENCE_ONLY_TEXT, STATUS_TEXT, isReferenceOnly, type TestResult, type TestStatus } from '@astly/shared';

import { useLanguage } from '../i18n/language';
import { fonts, statusColor, useColors } from './theme';

type Variant = 'title' | 'heading' | 'body' | 'small' | 'mono' | 'label';

const variantStyle: Record<Variant, TextStyle> = {
  title: { ...fonts.semibold, fontSize: 24, lineHeight: 34 },
  heading: { ...fonts.semibold, fontSize: 17, lineHeight: 26 },
  body: { ...fonts.regular, fontSize: 15, lineHeight: 24 },
  small: { ...fonts.regular, fontSize: 13, lineHeight: 20 },
  mono: { ...fonts.mono, fontSize: 13, lineHeight: 20 },
  label: { ...fonts.semibold, fontSize: 13, lineHeight: 20 },
};

/** Thai marks that attach to the previous character; a joiner must never separate them from it. */
const THAI_COMBINING = /[\u0E31\u0E33-\u0E3A\u0E47-\u0E4E]/;
const THAI = /[\u0E00-\u0E7F]/;

/**
 * Joins Thai grapheme clusters with U+2060 WORD JOINER so a short label cannot wrap. Android
 * rounds a shrink-wrapped text's measured width down by a fraction of a pixel; Thai allows a
 * line break between almost any two words, so the last word then drops onto a line the view
 * has no height for ("ไม่ได้ตรวจ" drew as "ไม่ได้").
 */
export function unbreakable(text: string): string {
  if (!THAI.test(text)) return text;
  let out = '';
  for (const ch of text) {
    if (out.length > 0 && !THAI_COMBINING.test(ch) && ch !== ' ') out += '\u2060';
    out += ch;
  }
  return out;
}

export function Text({
  variant = 'body',
  muted,
  color,
  style,
  ...rest
}: TextProps & { variant?: Variant; muted?: boolean; color?: string }) {
  const colors = useColors();
  return (
    <RNText
      // Android's default "highQuality" break strategy measures some Thai words narrower than
      // they draw, so the last syllable wraps out of sight. "simple" measures them correctly.
      textBreakStrategy="simple"
      {...rest}
      style={[variantStyle[variant], { color: color ?? (muted ? colors.muted : colors.text) }, style]}
    />
  );
}

/** Scrolling page with the standard gutter; `footer` stays pinned above the system bar. */
export function Screen({
  children,
  footer,
  scroll = true,
  padded = true,
}: {
  children: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  padded?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const body = padded ? styles.padded : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {scroll ? (
        <ScrollView contentContainerStyle={[body, styles.gap]} contentInsetAdjustmentBehavior="automatic">
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, body, styles.gap]}>{children}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16), borderTopColor: colors.line, backgroundColor: colors.background }]}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const background =
    kind === 'primary' ? colors.accent : kind === 'secondary' ? colors.surfaceStrong : 'transparent';
  const foreground =
    kind === 'primary' ? colors.accentText : kind === 'danger' ? colors.fail : colors.text;
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: background, opacity: inactive ? 0.5 : pressed ? 0.75 : 1 },
        kind === 'ghost' || kind === 'danger' ? { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line } : null,
        style,
      ]}>
      {busy ? <ActivityIndicator color={foreground} /> : icon}
      <Text variant="heading" color={foreground} style={styles.buttonLabel} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, style]}>{children}</View>;
}

export function Divider() {
  const colors = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line }} />;
}

export function ProgressBar({ value }: { value: number }) {
  const colors = useColors();
  return (
    <View style={[styles.progress, { backgroundColor: colors.surfaceStrong }]}>
      <View style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, height: '100%', backgroundColor: colors.accent }} />
    </View>
  );
}

const STATUS_ICONS = {
  PASS: CircleCheck,
  WARNING: TriangleAlert,
  FAIL: CircleX,
  NOT_TESTED: CircleMinus,
  NOT_SUPPORTED: CircleSlash,
  INCONCLUSIVE: CircleHelp,
} as const;

/** Colour, icon and word together, so the status never depends on colour alone. */
export function StatusBadge({ status, result, compact }: { status?: TestStatus; result?: TestResult; compact?: boolean }) {
  const colors = useColors();
  const { language } = useLanguage();
  const value: TestStatus = result?.status ?? status ?? 'NOT_TESTED';
  const referenceOnly = result != null && isReferenceOnly(result);
  const color = statusColor(colors, value);
  const Icon = STATUS_ICONS[value];
  const label = referenceOnly ? REFERENCE_ONLY_TEXT[language] : STATUS_TEXT[value][language];
  return (
    <View style={styles.badge} accessibilityLabel={label}>
      <Icon size={compact ? 16 : 18} color={color} strokeWidth={2} />
      {/* One line: on Android the semibold Thai face can measure narrower than it draws, which
          pushed the last syllable onto a second line that the badge has no room to show. */}
      <Text variant="label" color={color} numberOfLines={1}>
        {unbreakable(label)}
      </Text>
    </View>
  );
}

export function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.row}>
      <Text variant="small" muted style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant={mono ? 'mono' : 'small'} style={styles.rowValue}>
        {value}
      </Text>
    </View>
  );
}

export function Bullet({ children }: { children: string }) {
  const colors = useColors();
  return (
    <View style={styles.bullet}>
      <View style={[styles.dot, { backgroundColor: colors.accent }]} />
      <Text style={{ flex: 1 }}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  padded: { padding: 16, paddingBottom: 32 },
  gap: { gap: 14 },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  button: {
    minHeight: 52,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  buttonLabel: { textAlign: 'center', flexShrink: 1 },
  card: { borderRadius: 14, padding: 16, gap: 10, borderWidth: StyleSheet.hairlineWidth },
  progress: { height: 6, borderRadius: 3, overflow: 'hidden' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  rowValue: { flexShrink: 1, textAlign: 'right', maxWidth: '60%' },
  bullet: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 9 },
});
