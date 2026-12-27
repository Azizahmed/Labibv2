'use client';
/**
 * The first screen's title and the agents around it. Every few seconds the title names another kind of work, in the
 * colour of the agent who does it, and that agent says a word. It is built showing the first; nothing moves for a reader
 * who asked their device for less motion, or while the pointer or the keyboard is on it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface Player { id: string; /** its face's picture */ src: string; name: string; says: string; /** the kind of work, when the title names it */ work?: string; color: string; x: number; y: number; size: number }

const useLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function Cast({ title, line, players, children }: { title: string; line: string; players: Player[]; children: React.ReactNode }) {
  const turns = players.filter((p) => p.work);
  const [at, setAt] = useState(0);
  const hold = useRef(false);
  const box = useRef<HTMLSpanElement>(null);
  const word = useRef<HTMLSpanElement>(null);
  const now = turns[at]!;
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => { if (!hold.current && !document.hidden) setAt((n) => (n + 1) % turns.length); }, 1600);
    return () => clearInterval(timer);
  }, [turns.length]);
  // the coloured block takes the new word's width
  useLayout(() => {
    const fit = () => { if (box.current && word.current) box.current.style.width = `${word.current.offsetWidth}px`; };
    fit();
    void document.fonts?.ready.then(fit);
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [at]);
  const pause = (on: boolean) => () => { hold.current = on; };
  return (
    <div className="cast" onPointerEnter={pause(true)} onPointerLeave={pause(false)} onFocus={pause(true)} onBlur={pause(false)}>
      <ul className="players" aria-hidden="true">
        {players.map((p, i) => (
          <li key={p.id} className={p.id === now.id ? 'on' : undefined} style={{ '--x': `${p.x}%`, '--y': `${p.y}%`, '--s': `${p.size}px`, '--d': `${-i * 0.9}s` } as React.CSSProperties}>
            <img src={p.src} alt="" width={p.size} height={p.size} decoding="async" />
            <span className={`bubble ${p.x < 5 ? 'near' : p.x > 88 ? 'far' : ''} ${p.y > 80 ? 'over' : ''}`}><b>{p.name}</b>{p.says}</span>
          </li>
        ))}
      </ul>
      <div className="mid">
        <h1 id="hero-title"><span className="sr">{title}</span><span aria-hidden="true">{line}<span className="block" ref={box} style={{ background: now.color }}><span key={now.id} ref={word}>{now.work}</span></span></span></h1>
        {children}
      </div>
    </div>
  );
}
