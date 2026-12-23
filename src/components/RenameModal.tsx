import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { ThemeColors } from '../theme/colors';
import { SpringPop, SpringPressable } from './Motion';

interface RenameModalProps {
  visible: boolean;
  initialName: string;
  extension?: string;
  title?: string;
  theme: ThemeColors;
  onSave: (finalName: string) => void | Promise<void>;
  onClose: () => void;
}

/**
 * Unified, keyboard-safe monochrome Rename modal anchored in the upper third
 * of the screen so the Android keyboard never overlaps or jitters it.
 */
export function RenameModal({
  visible,
  initialName,
  extension = '',
  title = 'Rename File',
  theme,
  onSave,
  onClose,
}: RenameModalProps) {
  const [draft, setDraft] = useState(initialName);

  useEffect(() => {
    if (visible) {
      setDraft(initialName);
    }
  }, [visible, initialName]);

  const handleSubmit = () => {
    const trimmed = draft.trim().replace(/[/\\:*?"<>|]/g, '_');
    if (!trimmed) return;
    const ext = extension ? `.${extension.replace(/^\./, '')}` : '';
    const finalName =
      ext && !trimmed.toLowerCase().endsWith(ext.toLowerCase())
        ? `${trimmed}${ext}`
        : trimmed;
    void onSave(finalName);
  };

  const cleanExt = extension ? `.${extension.replace(/^\./, '').toLowerCase()}` : '';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <SpringPop
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <X size={20} color={theme.textMuted} />
            </TouchableOpacity>
          </View>

          <View
            style={[
              styles.inputRow,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.border,
              },
            ]}
          >
            <TextInput
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={handleSubmit}
              autoFocus
              selectTextOnFocus
              returnKeyType="done"
              placeholder="Enter file name…"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text }]}
            />
            {Boolean(cleanExt) && (
              <Text style={[styles.extBadge, { color: theme.textMuted }]}>
                {cleanExt}
              </Text>
            )}
          </View>

          <View style={styles.btnRow}>
            <SpringPressable
              scaleTo={0.96}
              onPress={onClose}
              style={[
                styles.secondaryBtn,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            >
              <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>
                Cancel
              </Text>
            </SpringPressable>
            <SpringPressable
              scaleTo={0.96}
              onPress={handleSubmit}
              style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
            >
              <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 14 }}>
                Save Name
              </Text>
            </SpringPressable>
          </View>
        </SpringPop>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-start',
    paddingTop: 96,
    paddingHorizontal: 22,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 13,
    gap: 8,
  },
  input: {
    flex: 1,
    height: 44,
    fontSize: 15,
  },
  extBadge: {
    fontSize: 13,
    fontWeight: '700',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    flex: 1.4,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
