// Bíp + rung (iOS không hỗ trợ rung -> nháy viền)
let ac: AudioContext | null = null;
export function unlockAudio() { try { ac ??= new (window.AudioContext || (window as any).webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch { } }
export function beep(kind: 'ok' | 'warn' | 'dup' = 'ok') {
  try {
    unlockAudio(); if (!ac) return;
    const tones = kind === 'ok' ? [1320] : kind === 'warn' ? [660, 520] : [880, 880];
    tones.forEach((f, i) => {
      const o = ac!.createOscillator(), g = ac!.createGain(), t = ac!.currentTime + i * 0.14;
      o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(ac!.destination); o.start(t); o.stop(t + 0.13);
    });
  } catch { }
  try { navigator.vibrate?.(kind === 'ok' ? 80 : [60, 60, 60]); } catch { }
  const f = document.createElement('div'); f.className = 'flash f-' + kind; document.body.appendChild(f); setTimeout(() => f.remove(), 350);
}
