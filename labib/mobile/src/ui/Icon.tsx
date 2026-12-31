/** The few icons the app uses, drawn as SVG (Feather's outlines, MIT) so no icon font has to load. */
import type { ColorValue } from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';

export type IconName =
  | 'bots' | 'groups' | 'approvals' | 'settings' | 'chevron-left' | 'chevron-right' | 'send' | 'stop' | 'plus' | 'monitor' | 'check' | 'x'
  | 'camera' | 'wifi' | 'link' | 'tool' | 'file' | 'image' | 'refresh' | 'shield' | 'sun' | 'moon' | 'globe' | 'bell' | 'info' | 'calendar'
  | 'clock' | 'star' | 'lock' | 'external' | 'chevron-down' | 'chevron-up' | 'alert' | 'sparkle' | 'qr' | 'keyboard' | 'help' | 'minus' | 'phone'
  // the team screens
  | 'grid' | 'puzzle' | 'repeat' | 'trash' | 'play' | 'search' | 'gear' | 'threads'
  // My tasks: the tab, a priority's flag, a task's status action
  | 'tasks' | 'flag' | 'more'
  // Floating chrome, Home, Composer, and Agent sheets
  | 'apps-plus' | 'laptop' | 'crown' | 'dice' | 'waveform' | 'pin' | 'cloud' | 'video';

export function Icon({ name, size = 22, color = '#fff', strokeWidth = 1.8, filled }: { name: IconName; size?: number; color?: ColorValue; strokeWidth?: number; /** drawn filled in its colour (a lit star) */ filled?: boolean }) {
  const p = { stroke: color, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'tasks' && (<>
        <Path {...p} d="m3 17 2 2 4-4" /><Path {...p} d="m3 7 2 2 4-4" />
        <Line {...p} x1={13} y1={6} x2={21} y2={6} /><Line {...p} x1={13} y1={12} x2={21} y2={12} /><Line {...p} x1={13} y1={18} x2={21} y2={18} />
      </>)}
      {name === 'flag' && (<>
        <Path {...p} {...(filled ? { fill: color } : {})} d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
        <Line {...p} x1={4} y1={22} x2={4} y2={15} />
      </>)}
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
      {name === 'file' && (<><Path {...p} d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><Polyline {...p} points="14 2 14 8 20 8" /></>)}
      {name === 'image' && (<><Rect {...p} x={3} y={3} width={18} height={18} rx={2} /><Circle {...p} cx={8.5} cy={8.5} r={1.5} /><Polyline {...p} points="21 15 16 10 5 21" /></>)}
      {name === 'refresh' && (<><Polyline {...p} points="23 4 23 10 17 10" /><Path {...p} d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></>)}
      {name === 'shield' && <Path {...p} d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />}
      {name === 'sun' && (<><Circle {...p} cx={12} cy={12} r={5} /><Line {...p} x1={12} y1={1} x2={12} y2={3} /><Line {...p} x1={12} y1={21} x2={12} y2={23} /><Line {...p} x1={4.22} y1={4.22} x2={5.64} y2={5.64} /><Line {...p} x1={18.36} y1={18.36} x2={19.78} y2={19.78} /><Line {...p} x1={1} y1={12} x2={3} y2={12} /><Line {...p} x1={21} y1={12} x2={23} y2={12} /><Line {...p} x1={4.22} y1={19.78} x2={5.64} y2={18.36} /><Line {...p} x1={18.36} y1={5.64} x2={19.78} y2={4.22} /></>)}
      {name === 'moon' && <Path {...p} d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />}
      {name === 'globe' && (<><Circle {...p} cx={12} cy={12} r={10} /><Line {...p} x1={2} y1={12} x2={22} y2={12} /><Path {...p} d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></>)}
      {name === 'bell' && (<><Path {...p} d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><Path {...p} d="M13.73 21a2 2 0 0 1-3.46 0" /></>)}
      {name === 'info' && (<><Circle {...p} cx={12} cy={12} r={10} /><Line {...p} x1={12} y1={16} x2={12} y2={12} /><Line {...p} x1={12} y1={8} x2={12.01} y2={8} /></>)}
      {name === 'calendar' && (<><Rect {...p} x={3} y={4} width={18} height={18} rx={2} /><Line {...p} x1={16} y1={2} x2={16} y2={6} /><Line {...p} x1={8} y1={2} x2={8} y2={6} /><Line {...p} x1={3} y1={10} x2={21} y2={10} /></>)}
      {name === 'clock' && (<><Circle {...p} cx={12} cy={12} r={10} /><Polyline {...p} points="12 6 12 12 16 14" /></>)}
      {name === 'star' && <Polygon {...p} fill={filled ? color : 'none'} points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />}
      {name === 'lock' && (<><Rect {...p} x={3} y={11} width={18} height={11} rx={2} /><Path {...p} d="M7 11V7a5 5 0 0 1 10 0v4" /></>)}
      {name === 'external' && (<><Path {...p} d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><Polyline {...p} points="15 3 21 3 21 9" /><Line {...p} x1={10} y1={14} x2={21} y2={3} /></>)}
      {name === 'chevron-down' && <Polyline {...p} points="6 9 12 15 18 9" />}
      {name === 'chevron-up' && <Polyline {...p} points="18 15 12 9 6 15" />}
      {name === 'alert' && (<><Path {...p} d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><Line {...p} x1={12} y1={9} x2={12} y2={13} /><Line {...p} x1={12} y1={17} x2={12.01} y2={17} /></>)}
      {name === 'sparkle' && <Path {...p} d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9z" />}
      {name === 'qr' && (<><Rect {...p} x={3} y={3} width={7} height={7} rx={1} /><Rect {...p} x={14} y={3} width={7} height={7} rx={1} /><Rect {...p} x={3} y={14} width={7} height={7} rx={1} /><Line {...p} x1={14} y1={14} x2={14} y2={17} /><Line {...p} x1={17} y1={17} x2={21} y2={17} /><Line {...p} x1={21} y1={14} x2={21} y2={21} /><Line {...p} x1={14} y1={21} x2={17} y2={21} /></>)}
      {name === 'keyboard' && (<><Rect {...p} x={2} y={6} width={20} height={12} rx={2} /><Line {...p} x1={6} y1={10} x2={6.01} y2={10} /><Line {...p} x1={10} y1={10} x2={10.01} y2={10} /><Line {...p} x1={14} y1={10} x2={14.01} y2={10} /><Line {...p} x1={18} y1={10} x2={18.01} y2={10} /><Line {...p} x1={8} y1={14} x2={16} y2={14} /></>)}
      {name === 'help' && (<><Circle {...p} cx={12} cy={12} r={10} /><Path {...p} d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><Line {...p} x1={12} y1={17} x2={12.01} y2={17} /></>)}
      {name === 'minus' && <Line {...p} x1={5} y1={12} x2={19} y2={12} />}
      {name === 'more' && (<>
        <Circle {...p} cx={5} cy={12} r={1} /><Circle {...p} cx={12} cy={12} r={1} /><Circle {...p} cx={19} cy={12} r={1} />
      </>)}
      {name === 'phone' && (<><Rect {...p} x={5} y={2} width={14} height={20} rx={2} /><Line {...p} x1={12} y1={18} x2={12.01} y2={18} /></>)}
      {name === 'tool' && <Path {...p} d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />}
      {name === 'grid' && (<><Rect {...p} x={3} y={3} width={7} height={7} rx={2} /><Rect {...p} x={14} y={3} width={7} height={7} rx={2} /><Rect {...p} x={3} y={14} width={7} height={7} rx={2} /><Rect {...p} x={14} y={14} width={7} height={7} rx={2} /></>)}
      {name === 'puzzle' && <Path {...p} d="M19.44 13.5a2.5 2.5 0 1 0 0-3H18V7a1 1 0 0 0-1-1h-3.5V4.56a2.5 2.5 0 1 0-3 0V6H7a1 1 0 0 0-1 1v3.5H4.56a2.5 2.5 0 1 0 0 3H6V17a1 1 0 0 0 1 1h3.5v1.44a2.5 2.5 0 1 0 3 0V18H17a1 1 0 0 0 1-1v-3.5z" />}
      {name === 'repeat' && (<><Polyline {...p} points="17 1 21 5 17 9" /><Path {...p} d="M3 11V9a4 4 0 0 1 4-4h14" /><Polyline {...p} points="7 23 3 19 7 15" /><Path {...p} d="M21 13v2a4 4 0 0 1-4 4H3" /></>)}
      {name === 'trash' && (<><Polyline {...p} points="3 6 5 6 21 6" /><Path {...p} d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><Path {...p} d="M10 11v6M14 11v6" /><Path {...p} d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></>)}
      {name === 'play' && <Polygon {...p} points="6 4 20 12 6 20 6 4" />}
      {name === 'search' && (<><Circle {...p} cx={11} cy={11} r={7} /><Line {...p} x1={21} y1={21} x2={16.65} y2={16.65} /></>)}
      {name === 'gear' && (<><Circle {...p} cx={12} cy={12} r={3} /><Path {...p} d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>)}
      {name === 'threads' && (<><Path {...p} d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><Line {...p} x1={8} y1={9} x2={16} y2={9} /><Line {...p} x1={8} y1={13} x2={13} y2={13} /></>)}
      {name === 'apps-plus' && (<>
        <Rect {...p} x={3} y={3} width={7} height={7} rx={2} />
        <Rect {...p} x={3} y={14} width={7} height={7} rx={2} />
        <Rect {...p} x={14} y={14} width={7} height={7} rx={2} />
        <Line {...p} x1={17.5} y1={3.5} x2={17.5} y2={9.5} />
        <Line {...p} x1={14.5} y1={6.5} x2={20.5} y2={6.5} />
      </>)}
      {name === 'laptop' && (<>
        <Rect {...p} x={3} y={4} width={18} height={12} rx={2} />
        <Line {...p} x1={2} y1={20} x2={22} y2={20} />
      </>)}
      {name === 'crown' && <Path {...p} d="M3 17l2-10 4.5 4.5L12 5l2.5 6.5L19 7l2 10H3z" />}
      {name === 'dice' && (<>
        <Rect {...p} x={3} y={3} width={18} height={18} rx={4} />
        <Circle cx={8.5} cy={8.5} r={1.2} fill={color} />
        <Circle cx={15.5} cy={8.5} r={1.2} fill={color} />
        <Circle cx={12} cy={12} r={1.2} fill={color} />
        <Circle cx={8.5} cy={15.5} r={1.2} fill={color} />
        <Circle cx={15.5} cy={15.5} r={1.2} fill={color} />
      </>)}
      {name === 'waveform' && (<>
        <Line {...p} x1={4} y1={10} x2={4} y2={14} />
        <Line {...p} x1={9} y1={6} x2={9} y2={18} />
        <Line {...p} x1={15} y1={4} x2={15} y2={20} />
        <Line {...p} x1={20} y1={9} x2={20} y2={15} />
      </>)}
      {name === 'pin' && (<>
        <Path {...p} d="M12 17v5" />
        <Path {...p} d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
      </>)}
      {name === 'cloud' && <Path {...p} d="M17.5 19H7a5 5 0 0 1-.5-9.97A6.5 6.5 0 0 1 19 10.5a4.5 4.5 0 0 1-1.5 8.5z" />}
      {name === 'video' && (<>
        <Polygon {...p} points="23 7 16 12 23 17 23 7" />
        <Rect {...p} x={1} y={5} width={15} height={14} rx={2} />
      </>)}
    </Svg>
  );
}
