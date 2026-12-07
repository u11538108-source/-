import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export type ImageSourceMode = 'library' | 'camera';

async function compressToDataUrl(
  uri: string,
  maxBytes: number,
  initialWidth = 850
): Promise<string> {
  const widths = [initialWidth, 720, 560, 420];
  const qualities = [0.7, 0.55, 0.42, 0.3];

  for (const width of widths) {
    for (const compress of qualities) {
      const result = await manipulateAsync(
        uri,
        [{ resize: { width } }],
        {
          compress,
          format: SaveFormat.JPEG,
          base64: true,
        }
      );
      if (result.base64) {
        const dataUrl = `data:image/jpeg;base64,${result.base64}`;
        if (dataUrl.length <= maxBytes) {
          return dataUrl;
        }
      }
    }
  }

  const fallback = await manipulateAsync(
    uri,
    [{ resize: { width: 320 } }],
    {
      compress: 0.25,
      format: SaveFormat.JPEG,
      base64: true,
    }
  );
  if (!fallback.base64) {
    throw new Error('Image compression failed');
  }
  const dataUrl = `data:image/jpeg;base64,${fallback.base64}`;
  if (dataUrl.length > maxBytes) {
    throw new Error('Compressed image exceeds allowed size limit');
  }
  return dataUrl;
}

export async function pickAndCompressImage(options: {
  source: ImageSourceMode;
  maxBytes?: number;
  allowMultiple?: boolean;
}): Promise<string[]> {
  const maxBytes = options.maxBytes ?? 240000;

  if (options.source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('CAMERA_PERMISSION_DENIED');
    }
    const picked = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      allowsEditing: false,
    });
    if (picked.canceled || !picked.assets?.length) {
      return [];
    }
    const compressed = await compressToDataUrl(picked.assets[0].uri, maxBytes);
    return [compressed];
  }

  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new Error('MEDIA_PERMISSION_DENIED');
  }
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.85,
    allowsMultipleSelection: Boolean(options.allowMultiple),
    selectionLimit: options.allowMultiple ? 6 : 1,
  });
  if (picked.canceled || !picked.assets?.length) {
    return [];
  }

  const results: string[] = [];
  for (const asset of picked.assets.slice(0, options.allowMultiple ? 6 : 1)) {
    const compressed = await compressToDataUrl(asset.uri, maxBytes);
    results.push(compressed);
  }
  return results;
}
