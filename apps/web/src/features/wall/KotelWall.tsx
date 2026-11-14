import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { buildWall } from './buildWall.ts';
import './wall.css';

interface KotelWallProps {
  /** מציג קיר בנוי מיד, בלי אנימציית הבנייה. */
  instant?: boolean;
  /** נקרא כשהאבן האחרונה נחתה במקומה. */
  onBuilt?: () => void;
  className?: string;
  children?: ReactNode;
}

const COURSES = 9;

function unitsForWidth(width: number): number {
  if (width < 520) return 12;
  if (width < 1000) return 18;
  return 26;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * הכותל: קיר אבנים שנבנה נדבך אחר נדבך, מלמטה למעלה.
 * האבנים התחתונות גדולות יותר, ולכל אבן שוליים מסותתים. בסיום עובר על הקיר
 * פס אור. תנועת העכבר מטה את הקיר מעט, ואבן שעוברים מעליה מתבלטת.
 */
export function KotelWall({ instant = false, onBuilt, className, children }: KotelWallProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const wallRef = useRef<HTMLDivElement>(null);
  const [units, setUnits] = useState(() => unitsForWidth(window.innerWidth));
  const [seed] = useState(() => Math.floor(Math.random() * 1_000_000));
  const skipAnimation = instant || prefersReducedMotion();

  const layout = useMemo(() => buildWall({ courses: COURSES, unitsPerCourse: units, seed }), [units, seed]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setUnits(unitsForWidth(entry.contentRect.width));
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const onBuiltRef = useRef(onBuilt);
  onBuiltRef.current = onBuilt;
  useEffect(() => {
    if (skipAnimation) {
      onBuiltRef.current?.();
      return;
    }
    const timer = window.setTimeout(() => onBuiltRef.current?.(), layout.buildDuration * 1000);
    return () => window.clearTimeout(timer);
    // הטיימר נקבע פעם אחת, בבנייה הראשונה. שינוי גודל חלון לא מפעיל אותו שוב.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skipAnimation]);

  useEffect(() => {
    const stage = stageRef.current;
    const wall = wallRef.current;
    if (!stage || !wall || prefersReducedMotion()) return;

    let frame = 0;
    const onMove = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = stage.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width - 0.5;
        const y = (event.clientY - bounds.top) / bounds.height - 0.5;
        wall.style.setProperty('--tilt-x', `${(x * 5).toFixed(2)}deg`);
        wall.style.setProperty('--tilt-y', `${(-y * 4).toFixed(2)}deg`);
      });
    };
    const onLeave = (): void => {
      cancelAnimationFrame(frame);
      wall.style.setProperty('--tilt-x', '0deg');
      wall.style.setProperty('--tilt-y', '0deg');
    };
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div
      ref={stageRef}
      className={`kotel-stage ${className ?? ''}`}
      data-instant={skipAnimation}
      style={{ '--sweep-delay': `${(layout.buildDuration + 0.1).toFixed(2)}s` } as CSSProperties}
    >
      <div ref={wallRef} className="kotel-wall" aria-hidden="true">
        {layout.courses.map((course, courseIndex) => (
          <div key={courseIndex} className="kotel-row" style={{ '--rh': course.heightRatio } as CSSProperties}>
            {course.stones.map((stone, stoneIndex) => (
              <div
                key={stoneIndex}
                className="kotel-stone"
                style={
                  {
                    '--w': stone.width,
                    '--dl': `${stone.lightnessDelta.toFixed(1)}%`,
                    '--r': `${stone.rotation.toFixed(1)}deg`,
                    '--d': `${stone.delay.toFixed(2)}s`,
                    '--px': `${stone.pits[0].toFixed(0)}%`,
                    '--py': `${stone.pits[1].toFixed(0)}%`,
                    '--qx': `${stone.pits[2].toFixed(0)}%`,
                    '--qy': `${stone.pits[3].toFixed(0)}%`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        ))}
      </div>
      <div className="kotel-sweep" aria-hidden="true" />
      {children}
    </div>
  );
}
