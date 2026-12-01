/**
 * A workspace's mark: its colour's tile and its pattern's dots on a 3×3 grid, drawn from the one source the computer's
 * window draws from too (`@labib/workspaces/marks` `markPaint`). A picture, so the same in both directions.
 */
import Svg, { Circle, Rect } from 'react-native-svg';
import { markPaint } from '../core/copyBot';

export function MarkTile({ mark, size = 28 }: { mark: { colour: number; pattern: number }; size?: number }) {
  const { fill, ink, dots } = markPaint(mark);
  const cell = size / 3;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Rect width={size} height={size} rx={size * 0.28} fill={fill} />
      {dots.map((on, i) => (on ? <Circle key={i} cx={cell * (i % 3) + cell / 2} cy={cell * Math.floor(i / 3) + cell / 2} r={cell * 0.22} fill={ink} /> : null))}
    </Svg>
  );
}
