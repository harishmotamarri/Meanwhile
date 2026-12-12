import { useEffect, useRef } from 'react';

interface Point {
  x: number;
  y: number;
}

interface Ripple extends Point {
  radius: number;
  opacity: number;
  born: number;
}

interface KineticGridProps {
  className?: string;
  globalColor?: 'default' | 'monochrome';
}

const CELL_SIZE = 55;
const INFLUENCE_RADIUS = 260;
const MAX_WARP = 24;
const LERP_SPEED = 0.08;
const LINE_BASE = { r: 26, g: 99, b: 84, a: 0.12 };
const NODE_BASE = { r: 26, g: 99, b: 84, a: 0.18 };
const MONOCHROME_BASE = { r: 255, g: 255, b: 255, a: 0.13 };

function lerp(start: number, end: number, amount: number): number {
  return start + (end - start) * amount;
}

function colorWithAlpha(
  base: { r: number; g: number; b: number; a: number },
  active: { r: number; g: number; b: number; a: number },
  amount: number,
): string {
  const red = Math.round(lerp(base.r, active.r, amount));
  const green = Math.round(lerp(base.g, active.g, amount));
  const blue = Math.round(lerp(base.b, active.b, amount));
  const alpha = lerp(base.a, active.a, amount);
  return `rgba(${red},${green},${blue},${alpha.toFixed(3)})`;
}

function getWarpedPoint(
  x: number,
  y: number,
  col: number,
  row: number,
  mouse: Point,
  ripples: Ripple[],
  cols: number,
  rows: number,
): { point: Point; proximity: number } {
  const colPin = Math.max(0, Math.min(1, col / 1.5, (cols - 1 - col) / 1.5));
  const rowPin = Math.max(0, Math.min(1, row / 1.5, (rows - 1 - row) / 1.5));
  const pinFactor = colPin * colPin * rowPin * rowPin;
  const dx = x - mouse.x;
  const dy = y - mouse.y;
  const distance = Math.hypot(dx, dy);
  const proximity = Math.max(0, 1 - distance / INFLUENCE_RADIUS) * pinFactor;

  let rippleX = 0;
  let rippleY = 0;
  for (const ripple of ripples) {
    const rippleDx = x - ripple.x;
    const rippleDy = y - ripple.y;
    const rippleDistance = Math.hypot(rippleDx, rippleDy);
    const difference = rippleDistance - ripple.radius;
    if (Math.abs(difference) < 55) {
      const strength = (1 - Math.abs(difference) / 55) * ripple.opacity * 18 * pinFactor;
      const angle = Math.atan2(rippleDy, rippleDx);
      const direction = difference < 0 ? -1 : 1;
      rippleX -= Math.cos(angle) * strength * direction;
      rippleY -= Math.sin(angle) * strength * direction;
    }
  }

  if (distance > 0 && distance < INFLUENCE_RADIUS && pinFactor > 0) {
    const progress = distance / INFLUENCE_RADIUS;
    const easing = (1 - progress) ** 2 * Math.min(1, distance / 60);
    const warp = easing * MAX_WARP * pinFactor;
    const angle = Math.atan2(dy, dx);
    return {
      point: {
        x: x - Math.cos(angle) * warp + rippleX,
        y: y - Math.sin(angle) * warp + rippleY,
      },
      proximity,
    };
  }

  return { point: { x: x + rippleX, y: y + rippleY }, proximity };
}

export function KineticGrid({ className = '', globalColor = 'default' }: KineticGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef<Point>({ x: -9999, y: -9999 });
  const targetMouseRef = useRef<Point>({ x: -9999, y: -9999 });
  const ripplesRef = useRef<Ripple[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    const context = canvas?.getContext('2d');
    if (!container || !canvas || !context) return;

    let width = 0;
    let height = 0;
    let frameId = 0;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const theme =
      globalColor === 'monochrome'
        ? {
            background: '#000000',
            lineActive: { r: 255, g: 255, b: 255, a: 0.9 },
            nodeActive: { r: 255, g: 255, b: 255, a: 1 },
            glow: '255,255,255',
            ripple: '255,255,255',
          }
        : {
            background: '#f8f9f8',
            lineActive: { r: 26, g: 99, b: 84, a: 0.7 },
            nodeActive: { r: 26, g: 99, b: 84, a: 0.9 },
            glow: '26,99,84',
            ripple: '64,132,115',
          };

    const draw = (now: number) => {
      context.clearRect(0, 0, width, height);
      context.fillStyle = theme.background;
      context.fillRect(0, 0, width, height);

      context.fillStyle =
        globalColor === 'monochrome' ? 'rgba(255,255,255,0.05)' : 'rgba(26,99,84,0.07)';
      for (let x = 14; x < width; x += 28) {
        for (let y = 14; y < height; y += 28) {
          context.beginPath();
          context.arc(x, y, 0.7, 0, Math.PI * 2);
          context.fill();
        }
      }

      const ripples = ripplesRef.current;
      for (let index = ripples.length - 1; index >= 0; index -= 1) {
        const ripple = ripples[index];
        const age = (now - ripple.born) / 1000;
        ripple.radius = Math.max(0, age * 400);
        ripple.opacity = Math.max(0, 1 - age * 1.2);
        if (ripple.opacity <= 0) ripples.splice(index, 1);
      }

      const cols = Math.max(2, Math.ceil(width / CELL_SIZE)) + 1;
      const rows = Math.max(2, Math.ceil(height / CELL_SIZE)) + 1;
      const cellWidth = width / (cols - 1);
      const cellHeight = height / (rows - 1);
      const points: Point[][] = [];
      const proximity: number[][] = [];
      const mouse = mouseRef.current;

      for (let row = 0; row < rows; row += 1) {
        points[row] = [];
        proximity[row] = [];
        for (let col = 0; col < cols; col += 1) {
          const result = getWarpedPoint(
            col * cellWidth,
            row * cellHeight,
            col,
            row,
            mouse,
            ripples,
            cols,
            rows,
          );
          points[row][col] = result.point;
          proximity[row][col] = result.proximity;
        }
      }

      const drawSegment = (
        start: Point,
        end: Point,
        startProximity: number,
        endProximity: number,
      ) => {
        const average = (startProximity + endProximity) / 2;
        const intensity = average * average * (3 - 2 * average);
        context.beginPath();
        context.moveTo(start.x, start.y);
        context.lineTo(end.x, end.y);
        const lineBase = globalColor === 'monochrome' ? MONOCHROME_BASE : LINE_BASE;
        context.strokeStyle = colorWithAlpha(lineBase, theme.lineActive, intensity);
        context.lineWidth = lerp(0.8, 1.5, intensity);
        context.stroke();
      };

      context.lineCap = 'butt';
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols - 1; col += 1) {
          drawSegment(
            points[row][col],
            points[row][col + 1],
            proximity[row][col],
            proximity[row][col + 1],
          );
        }
      }
      for (let col = 0; col < cols; col += 1) {
        for (let row = 0; row < rows - 1; row += 1) {
          drawSegment(
            points[row][col],
            points[row + 1][col],
            proximity[row][col],
            proximity[row + 1][col],
          );
        }
      }

      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const point = points[row][col];
          const amount = proximity[row][col] ** 2 * (3 - 2 * proximity[row][col]);
          const radius = lerp(1.8, 3.2, amount);

          if (amount > 0.3) {
            const glowRadius = radius + lerp(0, 6, (amount - 0.3) / 0.7);
            const glow = context.createRadialGradient(
              point.x,
              point.y,
              radius * 0.5,
              point.x,
              point.y,
              glowRadius,
            );
            glow.addColorStop(0, `rgba(${theme.glow},${(amount * 0.3).toFixed(3)})`);
            glow.addColorStop(1, `rgba(${theme.glow},0)`);
            context.beginPath();
            context.arc(point.x, point.y, glowRadius, 0, Math.PI * 2);
            context.fillStyle = glow;
            context.fill();
          }

          context.beginPath();
          context.arc(point.x, point.y, radius, 0, Math.PI * 2);
          context.fillStyle = colorWithAlpha(
            globalColor === 'monochrome' ? MONOCHROME_BASE : NODE_BASE,
            theme.nodeActive,
            amount,
          );
          context.fill();
        }
      }

      for (const ripple of ripples) {
        context.beginPath();
        context.arc(ripple.x, ripple.y, ripple.radius, 0, Math.PI * 2);
        context.strokeStyle = `rgba(${theme.ripple},${(ripple.opacity * 0.28).toFixed(3)})`;
        context.lineWidth = 1.5;
        context.stroke();
      }
    };

    const animate = (now: number) => {
      const mouse = mouseRef.current;
      const target = targetMouseRef.current;
      mouse.x = lerp(mouse.x, target.x, 0.08);
      mouse.y = lerp(mouse.y, target.y, 0.08);
      draw(now);
      if (!reducedMotion) frameId = window.requestAnimationFrame(animate);
    };

    const resize = () => {
      const bounds = container.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      if (reducedMotion) draw(performance.now());
    };

    const observer = new ResizeObserver(resize);
    const updatePointer = (event: PointerEvent) => {
      const bounds = container.getBoundingClientRect();
      targetMouseRef.current = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
    };
    const clearPointer = () => {
      targetMouseRef.current = { x: -9999, y: -9999 };
    };
    const addRipple = (event: PointerEvent) => {
      const bounds = container.getBoundingClientRect();
      ripplesRef.current.push({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
        radius: 0,
        opacity: 1,
        born: performance.now(),
      });
    };

    observer.observe(container);
    container.addEventListener('pointermove', updatePointer);
    container.addEventListener('pointerleave', clearPointer);
    container.addEventListener('pointerdown', addRipple);
    resize();
    frameId = window.requestAnimationFrame(animate);

    return () => {
      observer.disconnect();
      container.removeEventListener('pointermove', updatePointer);
      container.removeEventListener('pointerleave', clearPointer);
      container.removeEventListener('pointerdown', addRipple);
      window.cancelAnimationFrame(frameId);
    };
  }, [globalColor]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 -z-10 h-full w-full ${className}`}
    />
  );
}
