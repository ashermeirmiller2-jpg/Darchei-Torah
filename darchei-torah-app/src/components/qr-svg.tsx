import { useMemo } from 'react';
import { Platform, View } from 'react-native';
import qrcode from 'qrcode-generator';

/** Inline SVG QR code — crisp at any print DPI and works 100% offline. */
export function QrCodeSvg({ value, size = 76 }: { value: string; size?: number }) {
  const pathData = useMemo(() => {
    if (Platform.OS !== 'web' || !value) return null;
    try {
      const qr = qrcode(0, 'M');
      qr.addData(value);
      qr.make();
      const count = qr.getModuleCount();
      let d = '';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            d += `M${c},${r}h1v1h-1z`;
          }
        }
      }
      return { count, d };
    } catch {
      return null;
    }
  }, [value]);

  if (Platform.OS !== 'web' || !pathData) return <View style={{ width: size, height: size }} />;

  return (
    <svg
      role="img"
      aria-label={`QR code for ${value}`}
      width={size}
      height={size}
      viewBox={`-1 -1 ${pathData.count + 2} ${pathData.count + 2}`}
      style={{ display: 'block', background: '#ffffff', borderRadius: 6, flexShrink: 0 }}
    >
      <rect x={-1} y={-1} width={pathData.count + 2} height={pathData.count + 2} fill="#ffffff" />
      <path d={pathData.d} fill="#102b45" />
    </svg>
  );
}
