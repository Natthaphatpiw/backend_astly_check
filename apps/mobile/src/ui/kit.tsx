import { ChevronRight, CircleCheck, CircleHelp, CircleMinus, CircleSlash, CircleX, Search, TriangleAlert, type LucideIcon } from 'lucide-react-native';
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
import Svg, { Path, Rect } from 'react-native-svg';

import { DISPLAY_STATUS_TEXT, displayStatus, qrMatrix, type DisplayStatus, type TestResult, type TestStatus } from '@astly/shared';

import { useLanguage } from '../i18n/language';
import { fonts, radius, space, statusTone, toneColors, useColors, type Tone } from './theme';

type Variant = 'display' | 'title' | 'heading' | 'body' | 'small' | 'caption' | 'mono' | 'label';

const variantStyle: Record<Variant, TextStyle> = {
  display: { ...fonts.semibold, fontSize: 28, lineHeight: 40 },
  title: { ...fonts.semibold, fontSize: 22, lineHeight: 32 },
  heading: { ...fonts.semibold, fontSize: 17, lineHeight: 26 },
  body: { ...fonts.regular, fontSize: 15, lineHeight: 24 },
  small: { ...fonts.regular, fontSize: 13, lineHeight: 20 },
  caption: { ...fonts.regular, fontSize: 12, lineHeight: 18 },
  mono: { ...fonts.mono, fontSize: 13, lineHeight: 20 },
  label: { ...fonts.semibold, fontSize: 13, lineHeight: 20 },
};

/** Thai marks that attach to the previous character; a joiner must never separate them from it. */
const THAI_COMBINING = /[ัำ-ฺ็-๎]/;
const THAI = /[฀-๿]/;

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
    if (out.length > 0 && !THAI_COMBINING.test(ch) && ch !== ' ') out += '⁠';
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
  topInset = false,
}: {
  children: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  /** For screens without a navigation header. */
  topInset?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const body = padded ? styles.padded : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: topInset ? insets.top : 0 }}>
      {scroll ? (
        <ScrollView contentContainerStyle={[body, styles.gap]} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, body, styles.gap]}>{children}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.lg), borderTopColor: colors.line, backgroundColor: colors.background }]}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

/**
 * primary: the one main action of a screen (brand orange). secondary: an equal alternative.
 * ghost: a way out such as skip. danger: destructive. Every button is at least 48 dp tall.
 */
export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  icon,
  style,
  compact,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const colors = useColors();
  const background = kind === 'primary' ? colors.brand : kind === 'secondary' ? colors.card : 'transparent';
  const foreground = kind === 'primary' ? colors.onBrand : kind === 'danger' ? colors.fail : kind === 'ghost' ? colors.muted : colors.text;
  const border = kind === 'secondary' ? colors.line : kind === 'danger' ? colors.failSoft : 'transparent';
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      disabled={inactive}
      onPress={onPress}
      android_ripple={{ color: kind === 'primary' ? 'rgba(255,255,255,0.25)' : colors.surfaceStrong }}
      style={({ pressed }) => [
        styles.button,
        compact ? styles.buttonCompact : null,
        { backgroundColor: background, borderColor: border, opacity: inactive ? 0.45 : pressed ? 0.85 : 1 },
        style,
      ]}>
      {busy ? <ActivityIndicator color={foreground} /> : icon}
      <Text variant="heading" color={foreground} style={styles.buttonLabel} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Card({ children, style, tone }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: Tone }) {
  const colors = useColors();
  const tinted = tone ? toneColors(colors, tone) : null;
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: tinted ? tinted.bg : colors.card, borderColor: tinted ? 'transparent' : colors.line, shadowColor: colors.shadow },
        tinted ? null : styles.cardShadow,
        style,
      ]}>
      {children}
    </View>
  );
}

export function Divider() {
  const colors = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line }} />;
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const colors = useColors();
  return (
    <View style={[styles.progress, { backgroundColor: colors.surfaceStrong }]} accessibilityRole="progressbar">
      <View style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: color ?? colors.brand }} />
    </View>
  );
}

const STATUS_ICONS: Record<DisplayStatus, LucideIcon> = {
  PASS: CircleCheck,
  WARNING: TriangleAlert,
  FAIL: CircleX,
  NOT_TESTED: CircleMinus,
  NOT_SUPPORTED: CircleSlash,
  INCONCLUSIVE: CircleHelp,
  REFERENCE_ONLY: CircleHelp,
  NO_SIGNAL: Search,
};

/** Colour, icon and word together, so the status never depends on colour alone. */
export function StatusBadge({ status, result, compact }: { status?: TestStatus; result?: TestResult; compact?: boolean }) {
  const colors = useColors();
  const { language } = useLanguage();
  const shown: DisplayStatus = result ? displayStatus(result) : (status ?? 'NOT_TESTED');
  const tone = toneColors(colors, statusTone(shown));
  const Icon = STATUS_ICONS[shown];
  const label = DISPLAY_STATUS_TEXT[shown][language];
  return (
    <View style={[styles.badge, { backgroundColor: tone.bg }]} accessibilityLabel={label}>
      <Icon size={compact ? 14 : 16} color={tone.fg} strokeWidth={2.2} />
      {/* One line: on Android the semibold Thai face can measure narrower than it draws, which
          pushed the last syllable onto a second line that the badge has no room to show. */}
      <Text variant={compact ? 'caption' : 'label'} color={tone.fg} numberOfLines={1} style={compact ? fonts.semibold : undefined}>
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
      <View style={[styles.dot, { backgroundColor: colors.brand }]} />
      <Text style={{ flex: 1 }}>{children}</Text>
    </View>
  );
}

/** An icon in a tinted circle: the leading visual of list rows and notices. */
export function IconCircle({ icon: Icon, tone = 'brand', size = 40 }: { icon: LucideIcon; tone?: Tone; size?: number }) {
  const colors = useColors();
  const c = toneColors(colors, tone);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon size={Math.round(size * 0.5)} color={c.fg} strokeWidth={2} />
    </View>
  );
}

/**
 * Says what is about to happen before it happens: a loud sound, the camera opening, a
 * recording. `points` are short lines, each with its own icon.
 */
export function Notice({
  title,
  body,
  icon,
  tone = 'brand',
  points,
}: {
  title: string;
  body?: string;
  icon: LucideIcon;
  tone?: Tone;
  points?: { icon: LucideIcon; text: string }[];
}) {
  const colors = useColors();
  const c = toneColors(colors, tone);
  return (
    <View style={[styles.notice, { backgroundColor: c.bg }]} accessibilityRole="alert">
      <View style={styles.noticeHeader}>
        <IconCircle icon={icon} tone={tone} size={36} />
        <Text variant="heading" style={{ flex: 1 }}>
          {title}
        </Text>
      </View>
      {body ? <Text variant="small">{body}</Text> : null}
      {points?.map((p) => (
        <View key={p.text} style={styles.noticePoint}>
          <p.icon size={18} color={c.fg} strokeWidth={2} style={{ marginTop: 3 }} />
          <Text variant="small" style={{ flex: 1 }}>
            {p.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A tappable row: leading icon, title, optional second line, chevron. At least 56 dp tall. */
export function ListItem({
  icon,
  tone,
  title,
  subtitle,
  trailing,
  onPress,
}: {
  icon?: LucideIcon;
  tone?: Tone;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  onPress?: () => void;
}) {
  const colors = useColors();
  const content = (
    <View style={styles.listItem}>
      {icon ? <IconCircle icon={icon} tone={tone} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="heading">{title}</Text>
        {subtitle ? (
          <Text variant="small" muted>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ?? (onPress ? <ChevronRight size={20} color={colors.muted} /> : null)}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} android_ripple={{ color: colors.surfaceStrong }}>
      {content}
    </Pressable>
  );
}

export function SectionTitle({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionTitle}>
      <Text variant="label" muted style={{ flex: 1 }}>
        {children}
      </Text>
      {action}
    </View>
  );
}

/** A filter chip; the selected one is filled. */
export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: selected ? colors.text : colors.surface, borderColor: selected ? colors.text : colors.line }]}>
      <Text variant="label" color={selected ? colors.background : colors.text} numberOfLines={1}>
        {unbreakable(label)}
      </Text>
    </Pressable>
  );
}

/** QR code drawn as vector paths. Always dark on white with a quiet zone, also in dark mode, so scanners read it. */
export function QrCode({ value, size = 168 }: { value: string; size?: number }) {
  const matrix = qrMatrix(value);
  const margin = 2;
  const total = matrix.length + margin * 2;
  let d = '';
  matrix.forEach((cells, row) => {
    cells.forEach((dark, col) => {
      if (dark) d += `M${col + margin} ${row + margin}h1v1h-1z`;
    });
  });
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${total} ${total}`} accessibilityLabel="QR code">
      <Rect width={total} height={total} fill="#FFFFFF" />
      <Path d={d} fill="#111827" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  padded: { padding: space.lg, paddingBottom: space.xxl },
  gap: { gap: space.lg },
  footer: { paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  button: {
    minHeight: 54,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  buttonCompact: { minHeight: 48, paddingHorizontal: 14 },
  buttonLabel: { textAlign: 'center', flexShrink: 1 },
  card: { borderRadius: radius.lg, padding: space.lg, gap: 10, borderWidth: 1 },
  cardShadow: { shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  progress: { height: 6, borderRadius: 3, overflow: 'hidden' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  rowValue: { flexShrink: 1, textAlign: 'right', maxWidth: '60%' },
  bullet: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 9 },
  notice: { borderRadius: radius.lg, padding: space.lg, gap: 10 },
  noticeHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  noticePoint: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
