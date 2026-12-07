import type { Criticality } from '../types';

let audioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/** Sintetiza una alarma sonora diferenciada por severidad sin requerir archivos externos. */
export function playAlertSound(severity: Criticality) {
  const ctx = getAudioCtx();
  if (!ctx) return;

  const pattern: Array<[number, number, number]> =
    severity === 'critical'
      ? [
          [880, 0, 0.16],
          [660, 0.18, 0.16],
          [880, 0.36, 0.22],
        ]
      : severity === 'high'
      ? [
          [740, 0, 0.14],
          [587, 0.16, 0.18],
        ]
      : [[523, 0, 0.15]];

  const base = ctx.currentTime;
  for (const [freq, offset, dur] of pattern) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = severity === 'critical' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, base + offset);
    gain.gain.setValueAtTime(0.001, base + offset);
    gain.gain.exponentialRampToValueAtTime(0.14, base + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, base + offset + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(base + offset);
    osc.stop(base + offset + dur + 0.02);
  }
}

export async function requestDesktopNotifications(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export function showDesktopNotification(
  title: string,
  body: string,
  onClick?: () => void
) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, {
      body,
      tag: `mon-red-${Date.now()}`,
      requireInteraction: false,
    });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
  } catch {
    // ignore browser restriction
  }
}
