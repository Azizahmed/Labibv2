/** The few icons the app uses, drawn as SVG (Feather's outlines, MIT) so no icon font has to load. */
import type { ColorValue } from 'react-native';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

export type IconName =
  | 'bots' | 'groups' | 'approvals' | 'settings' | 'chevron-left' | 'chevron-right' | 'send' | 'stop' | 'plus' | 'monitor' | 'check' | 'x'
  | 'camera' | 'wifi' | 'link' | 'tool';

export function Icon({ name, size = 22, color = '#fff', strokeWidth = 1.8 }: { name: IconName; size?: number; color?: ColorValue; strokeWidth?: number }) {
  const p = { stroke: color, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'bots' && <Path {...p} d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />}
      {name === 'groups' && (<>
        <Path {...p} d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <Circle {...p} cx={9} cy={7} r={4} />
        <Path {...p} d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <Path {...p} d="M16 3.13a4 4 0 0 1 0 7.75" />
      </>)}
      {name === 'approvals' && (<>
        <Path {...p} d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <Polyline {...p} points="9 12 11 14 15 10" />
      </>)}
      {name === 'settings' && (<>
        <Line {...p} x1={4} y1={21} x2={4} y2={14} /><Line {...p} x1={4} y1={10} x2={4} y2={3} />
        <Line {...p} x1={12} y1={21} x2={12} y2={12} /><Line {...p} x1={12} y1={8} x2={12} y2={3} />
        <Line {...p} x1={20} y1={21} x2={20} y2={16} /><Line {...p} x1={20} y1={12} x2={20} y2={3} />
        <Line {...p} x1={1} y1={14} x2={7} y2={14} /><Line {...p} x1={9} y1={8} x2={15} y2={8} /><Line {...p} x1={17} y1={16} x2={23} y2={16} />
      </>)}
      {name === 'chevron-left' && <Polyline {...p} points="15 18 9 12 15 6" />}
      {name === 'chevron-right' && <Polyline {...p} points="9 18 15 12 9 6" />}
      {name === 'send' && (<><Line {...p} x1={22} y1={2} x2={11} y2={13} /><Path {...p} d="M22 2l-7 20-4-9-9-4 20-7z" /></>)}
      {name === 'stop' && <Rect {...p} x={6} y={6} width={12} height={12} rx={2} fill={color} />}
      {name === 'plus' && (<><Line {...p} x1={12} y1={5} x2={12} y2={19} /><Line {...p} x1={5} y1={12} x2={19} y2={12} /></>)}
      {name === 'monitor' && (<><Rect {...p} x={2} y={3} width={20} height={14} rx={2} /><Line {...p} x1={8} y1={21} x2={16} y2={21} /><Line {...p} x1={12} y1={17} x2={12} y2={21} /></>)}
      {name === 'check' && <Polyline {...p} points="20 6 9 17 4 12" />}
      {name === 'x' && (<><Line {...p} x1={18} y1={6} x2={6} y2={18} /><Line {...p} x1={6} y1={6} x2={18} y2={18} /></>)}
      {name === 'camera' && (<><Path {...p} d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><Circle {...p} cx={12} cy={13} r={4} /></>)}
      {name === 'wifi' && (<><Path {...p} d="M5 12.55a11 11 0 0 1 14.08 0" /><Path {...p} d="M1.42 9a16 16 0 0 1 21.16 0" /><Path {...p} d="M8.53 16.11a6 6 0 0 1 6.95 0" /><Line {...p} x1={12} y1={20} x2={12.01} y2={20} /></>)}
      {name === 'link' && (<><Path {...p} d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><Path {...p} d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>)}
      {name === 'tool' && <Path {...p} d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />}
    </Svg>
  );
}
