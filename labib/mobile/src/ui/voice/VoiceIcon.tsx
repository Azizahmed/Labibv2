/** The voice screens' icons (Feather's outlines, MIT, as ui/Icon.tsx draws its own). */
import type { ColorValue } from 'react-native';
import Svg, { Line, Path, Polygon, Polyline } from 'react-native-svg';

export type VoiceIconName = 'mic' | 'mic-off' | 'phone' | 'phone-off' | 'play' | 'download' | 'trash' | 'refresh';

export function VoiceIcon({ name, size = 22, color = '#fff', strokeWidth = 1.8 }: { name: VoiceIconName; size?: number; color?: ColorValue; strokeWidth?: number }) {
  const p = { stroke: color, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {(name === 'mic' || name === 'mic-off') && (<>
        <Path {...p} d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <Path {...p} d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <Line {...p} x1={12} y1={19} x2={12} y2={23} />
        <Line {...p} x1={8} y1={23} x2={16} y2={23} />
        {name === 'mic-off' && <Line {...p} x1={1} y1={1} x2={23} y2={23} />}
      </>)}
      {name === 'phone' && <Path {...p} d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />}
      {name === 'phone-off' && (<>
        <Path {...p} d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7a2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91" />
        <Line {...p} x1={23} y1={1} x2={1} y2={23} />
      </>)}
      {name === 'play' && <Polygon {...p} points="6 3 20 12 6 21 6 3" />}
      {name === 'download' && (<>
        <Path {...p} d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <Polyline {...p} points="7 10 12 15 17 10" />
        <Line {...p} x1={12} y1={15} x2={12} y2={3} />
      </>)}
      {name === 'trash' && (<>
        <Polyline {...p} points="3 6 5 6 21 6" />
        <Path {...p} d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      </>)}
      {name === 'refresh' && (<>
        <Polyline {...p} points="23 4 23 10 17 10" />
        <Path {...p} d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
      </>)}
    </Svg>
  );
}
