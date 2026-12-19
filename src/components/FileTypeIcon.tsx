import React from 'react';
import {
  Archive,
  Code2,
  File,
  FileText,
  FileType,
  Image as ImageIcon,
  Presentation,
  Table,
} from 'lucide-react-native';
import { DocumentCategory } from '../types/document';

interface Props {
  category: DocumentCategory;
  color: string;
  size?: number;
}

export function FileTypeIcon({ category, color, size = 18 }: Props) {
  switch (category) {
    case 'pdf':
      return <FileText size={size} color={color} />;
    case 'doc':
      return <FileType size={size} color={color} />;
    case 'sheet':
      return <Table size={size} color={color} />;
    case 'slide':
      return <Presentation size={size} color={color} />;
    case 'text':
      return <Code2 size={size} color={color} />;
    case 'archive':
      return <Archive size={size} color={color} />;
    case 'image':
      return <ImageIcon size={size} color={color} />;
    default:
      return <File size={size} color={color} />;
  }
}
