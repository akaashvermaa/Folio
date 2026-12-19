import React, { useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Folder, Plus, Tag, Trash2 } from 'lucide-react-native';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { getTheme } from '../../src/theme/colors';

export default function CollectionsScreen() {
  const router = useRouter();
  const {
    collections,
    tags,
    darkMode,
    addCollection,
    removeCollection,
    addTag,
    setActiveCollection,
    setActiveTag,
  } = useDocumentStore();

  const theme = getTheme(darkMode);
  const [colName, setColName] = useState('');
  const [tagName, setTagName] = useState('');

  const handleAddCollection = async () => {
    if (!colName.trim()) return;
    try {
      await addCollection(colName.trim());
      setColName('');
    } catch {
      Alert.alert('Duplicate Name', 'A collection with this name already exists.');
    }
  };

  const handleAddTag = async () => {
    if (!tagName.trim()) return;
    try {
      await addTag(tagName.trim());
      setTagName('');
    } catch {
      Alert.alert('Duplicate Tag', 'This tag already exists.');
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: theme.text }]}>Collections & Tags</Text>
        <Text style={[styles.sub, { color: theme.textMuted }]}>
          Group PDFs, spreadsheets, slides, and docs by project or topic.
        </Text>

        {/* Create Collection */}
        <View style={styles.inputRow}>
          <TextInput
            value={colName}
            onChangeText={setColName}
            placeholder="New collection (e.g. Tax 2026, Work)…"
            placeholderTextColor={theme.textMuted}
            style={[
              styles.input,
              { backgroundColor: theme.surface, color: theme.text, borderColor: theme.border },
            ]}
          />
          <TouchableOpacity
            style={[styles.addBtn, { backgroundColor: theme.accent }]}
            onPress={handleAddCollection}
          >
            <Plus size={18} color={theme.accentText} />
          </TouchableOpacity>
        </View>

        <View style={styles.list}>
          {collections.map((col) => (
            <TouchableOpacity
              key={col.id}
              onPress={() => {
                setActiveCollection(col.id);
                router.push('/(tabs)');
              }}
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Folder size={20} color={theme.text} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontWeight: '700', fontSize: 15 }}>
                  {col.name}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                  {col.documentCount ?? 0} documents
                </Text>
              </View>
              <TouchableOpacity onPress={() => void removeCollection(col.id)}>
                <Trash2 size={17} color={theme.textMuted} />
              </TouchableOpacity>
            </TouchableOpacity>
          ))}
        </View>

        {/* Tags Section */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Tags</Text>
        <View style={styles.inputRow}>
          <TextInput
            value={tagName}
            onChangeText={setTagName}
            placeholder="New tag (e.g. urgent, invoice)…"
            placeholderTextColor={theme.textMuted}
            style={[
              styles.input,
              { backgroundColor: theme.surface, color: theme.text, borderColor: theme.border },
            ]}
          />
          <TouchableOpacity
            style={[styles.addBtn, { backgroundColor: theme.accent }]}
            onPress={handleAddTag}
          >
            <Plus size={18} color={theme.accentText} />
          </TouchableOpacity>
        </View>

        <View style={styles.tagWrap}>
          {tags.map((tag) => (
            <TouchableOpacity
              key={tag.id}
              onPress={() => {
                setActiveTag(tag.id);
                router.push('/(tabs)');
              }}
              style={[
                styles.tagChip,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Tag size={13} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>
                #{tag.name} ({tag.documentCount ?? 0})
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: '800' },
  sub: { fontSize: 13, marginBottom: 4 },
  inputRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  addBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { gap: 8 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  sectionTitle: { fontSize: 18, fontWeight: '800', marginTop: 12 },
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
});
