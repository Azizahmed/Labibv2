/**
 * The moving mark over a face (core/faceMarks.ts), as the desktop's avatar.css moves it: the dots pulse in turn, the
 * line is written, the cog turns a tooth and rests, the blue dot beats. Only transforms and opacity, on the native
 * driver. Nothing moves while the app is behind another, its screen isn't the one on top, the face is scrolled away or
 * the phone asks for less motion: the mark then stands still, the same drawing.
 */
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type RefObject } from 'react';
import { AccessibilityInfo, Animated, AppState, Dimensions, Easing, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { FaceLayers, Move } from '../core/faceMarks';

/** One listener of each for every face: whether the app is in front and the phone allows motion. */
let front = AppState.currentState !== 'background';
let reduced = true;
const watchers = new Set<() => void>();
let watching = false;
const told = () => watchers.forEach((f) => f());
function watch(f: () => void): () => void {
  if (!watching) {
    watching = true;
    AppState.addEventListener('change', (s) => { front = s === 'active'; told(); });
    AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => { reduced = on; told(); });
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => { reduced = on; told(); });
  }
  watchers.add(f);
  return () => { watchers.delete(f); };
}
const allowed = () => front && !reduced;

/** how often a moving face looks whether it is still on the screen: a list keeps rows it has scrolled away from */
const LOOK_MS = 1000;

export function useMoving(box: RefObject<ComponentRef<typeof View> | null>): boolean {
  const may = useSyncExternalStore(watch, allowed, allowed);
  const focused = useIsFocused();
  const [seen, setSeen] = useState(true);
  const live = may && focused;
  useEffect(() => {
    if (!live) return;
    const look = () => box.current?.measureInWindow((x, y, w, h) => {
      const screen = Dimensions.get('window');
      // a face not laid out yet has no size: that is no reason to stop
      if (w && h) setSeen(x + w > 0 && y + h > 0 && x < screen.width && y < screen.height);
    });
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [live, box]);
  return live && seen;
}

/** One turn of each motion (ms), and where it happens on the face's 100 x 100 box (the marks are in its top end corner). */
const CYCLE: Record<Move, number> = { dot: 1200, ink: 1800, cog: 900, ping: 1400 };
const ORIGIN = { cog: '81% 18%', ping: '87% 13%' };
const BUBBLE = '75% 15%';
/** the line being written: its own box */
const INK = { x: 62, y: 9, w: 28, h: 11 };
const STEPS = Array.from({ length: 13 }, (_, i) => i / 12);
/** the i-th dot's opacity over one turn: each a sixth after the one before */
const dotAt = (i: number) => STEPS.map((t) => 0.25 + 0.75 * (1 - Math.abs(((t - i / 6 + 1) % 1) * 2 - 1)));

function Piece({ move, xml, index, size, turn, moving }: { move: Move; xml: string; index: number; size: number; turn: Animated.Value; moving: boolean }) {
  const art = <SvgXml xml={xml} width={size} height={size} />;
  // at rest every piece is whole and in its place
  if (!moving) return <View style={StyleSheet.absoluteFill}>{art}</View>;
  if (move === 'ink') {
    // a window that slides in over a line that stays put: the line is written from its start
    const px = (n: number) => (n * size) / 100;
    const slide = turn.interpolate({ inputRange: [0, 0.7, 1], outputRange: [-px(INK.w), 0, 0] });
    return (
      <Animated.View style={{ position: 'absolute', left: px(INK.x), top: px(INK.y), width: px(INK.w), height: px(INK.h), overflow: 'hidden', transform: [{ translateX: slide }] }}>
        <Animated.View style={{ position: 'absolute', left: -px(INK.x), top: -px(INK.y), width: size, height: size, transform: [{ translateX: Animated.multiply(slide, -1) }] }}>{art}</Animated.View>
      </Animated.View>
    );
  }
  const style = move === 'dot'
    ? { opacity: turn.interpolate({ inputRange: STEPS, outputRange: dotAt(index) }) }
    : move === 'cog'
      ? { transformOrigin: ORIGIN.cog, transform: [{ rotate: turn.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: ['0deg', '0deg', '60deg', '60deg'] }) }] }
      : { transformOrigin: ORIGIN.ping, transform: [{ scale: turn.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.18, 1] }) }] };
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{art}</Animated.View>;
}

/** The mark of one state: it comes in once when the state changes (give it the state as its `key`), then moves. */
export function LiveMark({ layers, size, moving }: { layers: FaceLayers; size: number; moving: boolean }) {
  const turn = useRef(new Animated.Value(0)).current;
  const here = useRef(new Animated.Value(0)).current;
  const move = layers.moving[0]?.move;
  useEffect(() => {
    if (!moving || !move) return;
    turn.setValue(0);
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: CYCLE[move], easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [moving, move, turn]);
  useEffect(() => {
    if (!moving) { here.setValue(1); return; }
    const come = Animated.timing(here, { toValue: 1, duration: 200, useNativeDriver: true });
    come.start();
    return () => come.stop();
  }, [moving, here]);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: here, transformOrigin: BUBBLE, transform: [{ scale: here.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]}>
      {layers.still ? <SvgXml xml={layers.still} width={size} height={size} /> : null}
      {layers.moving.map((p, i) => <Piece key={i} move={p.move} xml={p.xml} index={i} size={size} turn={turn} moving={moving} />)}
    </Animated.View>
  );
}
