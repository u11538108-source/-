import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
} from 'react-native';
import { ThemeColors, useAppTheme } from '../theme';
import { ApartmentStatus } from '../types/apartments';

export const StatusBadge: React.FC<{
  status: ApartmentStatus;
  label: string;
  isRtl?: boolean;
}> = ({ status, label, isRtl = true }) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const palette =
    status === 'reserved'
      ? { bg: colors.redBg, border: colors.redBorder, text: colors.redDark, dot: colors.red }
      : status === 'cleaning'
        ? {
            bg: colors.amberBg,
            border: colors.amberBorder,
            text: colors.amberDark,
            dot: colors.amber,
          }
        : {
            bg: colors.greenBg,
            border: colors.greenBorder,
            text: colors.greenDark,
            dot: colors.green,
          };

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          flexDirection: isRtl ? 'row-reverse' : 'row',
        },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: palette.dot }]} />
      <Text style={[styles.badgeText, { color: palette.text }]}>{label}</Text>
    </View>
  );
};

export interface SegmentedOption<T extends string> {
  key: T;
  label: string;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  isRtl = true,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  isRtl?: boolean;
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={[styles.segContainer, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <TouchableOpacity
            key={opt.key}
            onPress={() => onChange(opt.key)}
            style={[styles.segBtn, active && styles.segBtnActive]}
          >
            <Text
              numberOfLines={1}
              style={[styles.segLabel, active && styles.segLabelActive]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export const PrimaryButton: React.FC<{
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  tone?: 'dark' | 'teal' | 'danger' | 'amber';
  icon?: React.ReactNode;
  isRtl?: boolean;
}> = ({ label, onPress, disabled, loading, tone = 'dark', icon, isRtl = true }) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const bg =
    tone === 'teal'
      ? colors.accent
      : tone === 'danger'
        ? colors.red
        : tone === 'amber'
          ? colors.amber
          : colors.primary;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        styles.primaryBtn,
        { backgroundColor: bg, flexDirection: isRtl ? 'row-reverse' : 'row' },
        (disabled || loading) && styles.disabledBtn,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={colors.white} />
      ) : (
        <>
          {icon}
          <Text style={styles.primaryBtnText}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
};

export const OutlineButton: React.FC<{
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
  tone?: 'default' | 'danger' | 'teal';
  isRtl?: boolean;
}> = ({ label, onPress, disabled, icon, tone = 'default', isRtl = true }) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const borderColor =
    tone === 'danger' ? colors.redBorder : tone === 'teal' ? colors.accent : colors.border;
  const textColor =
    tone === 'danger' ? colors.redDark : tone === 'teal' ? colors.accent : colors.ink;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.outlineBtn,
        {
          borderColor,
          flexDirection: isRtl ? 'row-reverse' : 'row',
        },
        disabled && styles.disabledBtn,
      ]}
    >
      {icon}
      <Text style={[styles.outlineBtnText, { color: textColor }]}>{label}</Text>
    </TouchableOpacity>
  );
};

export const FieldLabel: React.FC<{ text: string; isRtl?: boolean }> = ({
  text,
  isRtl = true,
}) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Text style={[styles.fieldLabel, { textAlign: isRtl ? 'right' : 'left' }]}>
      {text}
    </Text>
  );
};

export const AppTextInput: React.FC<
  TextInputProps & { isRtl?: boolean; forceLtr?: boolean }
> = ({ isRtl = true, forceLtr = false, style, ...props }) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <TextInput
      placeholderTextColor={colors.inkSubtle}
      {...props}
      style={[
        styles.input,
        {
          textAlign: forceLtr ? 'left' : isRtl ? 'right' : 'left',
        },
        style,
      ]}
    />
  );
};

export const EmptyCard: React.FC<{
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.emptyCard}>
      {icon ? <View style={styles.emptyIconWrap}>{icon}</View> : null}
      <Text style={styles.emptyTitle}>{title}</Text>
      {description ? <Text style={styles.emptyDesc}>{description}</Text> : null}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    badge: {
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderRadius: 6,
      paddingHorizontal: 9,
      paddingVertical: 4,
      alignSelf: 'flex-start',
    },
    dot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    badgeText: {
      fontSize: 11,
      fontWeight: '700',
    },
    segContainer: {
      backgroundColor: c.surfaceAlt,
      borderRadius: 12,
      padding: 4,
      gap: 4,
    },
    segBtn: {
      flex: 1,
      minHeight: 38,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    segBtnActive: {
      backgroundColor: c.surface,
      shadowColor: '#0F172A',
      shadowOpacity: 0.08,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    segLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkSecondary,
    },
    segLabelActive: {
      color: c.ink,
      fontWeight: '700',
    },
    primaryBtn: {
      minHeight: 46,
      borderRadius: 12,
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    primaryBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: c.white,
    },
    outlineBtn: {
      minHeight: 44,
      borderRadius: 12,
      borderWidth: 1,
      backgroundColor: c.surface,
      paddingHorizontal: 12,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    outlineBtnText: {
      fontSize: 12,
      fontWeight: '700',
    },
    disabledBtn: {
      opacity: 0.55,
    },
    fieldLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkSecondary,
      marginBottom: 6,
    },
    input: {
      minHeight: 46,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.bg,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: c.ink,
    },
    emptyCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: c.borderStrong,
      borderRadius: 18,
      padding: 24,
      alignItems: 'center',
      gap: 8,
    },
    emptyIconWrap: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: c.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    emptyTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: c.ink,
      textAlign: 'center',
    },
    emptyDesc: {
      fontSize: 12,
      lineHeight: 19,
      color: c.inkMuted,
      textAlign: 'center',
    },
    emptyAction: {
      marginTop: 8,
      width: '100%',
    },
  });
