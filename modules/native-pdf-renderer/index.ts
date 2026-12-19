import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativePdfRendererInterface {
  getPageCount(filePath: string): Promise<number>;
  renderPageToImage(
    filePath: string,
    pageIndex: number,
    targetWidth: number,
    outputPath: string
  ): Promise<{ uri: string; width: number; height: number }>;
}

const NativePdfRenderer =
  requireOptionalNativeModule<NativePdfRendererInterface>('NativePdfRenderer');

export function isNativePdfRendererAvailable(): boolean {
  return NativePdfRenderer !== null;
}

export default NativePdfRenderer;
