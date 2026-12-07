import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ThemeColors, useAppTheme } from '../theme';
import { SheetModal } from './SheetModal';

interface ConfirmSheetProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  busy?: boolean;
  isRtl?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmSheet: React.FC<ConfirmSheetProps> = ({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = true,
  busy = false,
  isRtl = true,
  onConfirm,
  onCancel,
}) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <SheetModal visible={visible} onClose={onCancel} title={title} isRtl={isRtl}>
      <Text style={[styles.message, { textAlign: isRtl ? 'right' : 'left' }]}>
        {message}
      </Text>
      <View style={[styles.actions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
        <TouchableOpacity
          onPress={onCancel}
          disabled={busy}
          style={[styles.btn, styles.cancelBtn]}
        >
          <Text style={styles.cancelText}>{cancelLabel}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onConfirm}
          disabled={busy}
          style={[
            styles.btn,
            destructive ? styles.destructiveBtn : styles.primaryBtn,
            busy && styles.disabled,
          ]}
        >
          <Text style={styles.confirmText}>{confirmLabel}</Text>
        </TouchableOpacity>
      </View>
    </SheetModal>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    message: {
      fontSize: 14,
      lineHeight: 22,
      color: c.inkSecondary,
    },
    actions: {
      gap: 10,
      marginTop: 6,
    },
    btn: {
      flex: 1,
      minHeight: 46,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 14,
    },
    cancelBtn: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    primaryBtn: {
      backgroundColor: c.primary,
    },
    destructiveBtn: {
      backgroundColor: c.red,
    },
    cancelText: {
      fontSize: 14,
      fontWeight: '700',
      color: c.ink,
    },
    confirmText: {
      fontSize: 14,
      fontWeight: '700',
      color: c.white,
    },
    disabled: {
      opacity: 0.55,
    },
  });
