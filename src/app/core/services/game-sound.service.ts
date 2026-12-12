import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class GameSoundService {
  readonly isMuted = signal(false);

  private readonly browser: boolean;
  private audioContext: AudioContext | null = null;
  private sonarTimer: ReturnType<typeof setInterval> | null = null;
  private sonarDistance = Number.POSITIVE_INFINITY;
  private readonly storageKey = 'hidespot360-muted';

  constructor(@Inject(PLATFORM_ID) platformId: object) {
    this.browser = isPlatformBrowser(platformId);
    if (!this.browser) {
      return;
    }
    try {
      this.isMuted.set(localStorage.getItem(this.storageKey) === 'true');
    } catch {
      this.isMuted.set(false);
    }
  }

  toggleMute(): void {
    this.isMuted.update((muted) => !muted);
    if (this.browser) {
      try {
        localStorage.setItem(this.storageKey, String(this.isMuted()));
      } catch {
        // Storage can be unavailable in privacy mode.
      }
    }
    if (this.isMuted()) {
      this.stopSonar();
    } else {
      this.getAudioContext();
      if (Number.isFinite(this.sonarDistance)) {
        this.playSonarPing(this.sonarDistance);
      }
    }
  }

  playSonarPing(distanceMeters: number): void {
    if (this.isMuted() || !this.browser || !Number.isFinite(distanceMeters)) {
      return;
    }

    this.sonarDistance = Math.max(0, distanceMeters);
    const intervalMs =
      this.sonarDistance <= 100 ? 550 :
      this.sonarDistance <= 400 ? 1500 :
      3000;

    if (this.sonarTimer) {
      clearInterval(this.sonarTimer);
    }
    this.playPulse(
      this.getSonarTone(this.sonarDistance),
      'sine',
      0.055,
      0.08
    );
    this.sonarTimer = setInterval(() => {
      if (!this.isMuted()) {
        this.playPulse(
          this.getSonarTone(this.sonarDistance),
          'sine',
          0.055,
          0.08
        );
      }
    }, intervalMs);
  }

  stopSonar(): void {
    if (this.sonarTimer) {
      clearInterval(this.sonarTimer);
      this.sonarTimer = null;
    }
  }

  playSpottedAlert(): void {
    if (this.isMuted() || !this.browser) {
      return;
    }
    this.scheduleTone(660, 'triangle', 0.075, 0, 0.09);
    this.scheduleTone(880, 'triangle', 0.075, 0.11, 0.09);
  }

  playCaptureFanfare(): void {
    if (this.isMuted() || !this.browser) {
      return;
    }
    [523, 659, 784].forEach((frequency, index) =>
      this.scheduleTone(frequency, 'triangle', 0.11, index * 0.12, 0.13)
    );
  }

  playCountdownTick(): void {
    if (this.isMuted() || !this.browser) {
      return;
    }
    this.scheduleTone(520, 'sine', 0.055, 0, 0.045);
  }

  private getSonarTone(distanceMeters: number): number {
    const normalized = Math.max(0, Math.min(1, 1 - distanceMeters / 400));
    return 320 + normalized * 460;
  }

  private playPulse(
    frequency: number,
    oscillatorType: OscillatorType,
    durationSeconds: number,
    volume: number
  ): void {
    this.scheduleTone(frequency, oscillatorType, durationSeconds, 0, volume);
  }

  private scheduleTone(
    frequency: number,
    oscillatorType: OscillatorType,
    durationSeconds: number,
    delaySeconds: number,
    volume: number
  ): void {
    const context = this.getAudioContext();
    if (!context) {
      return;
    }
    try {
      const start = context.currentTime + delaySeconds;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = oscillatorType;
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSeconds);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + durationSeconds + 0.02);
    } catch {
      // Audio is best-effort and must never interrupt gameplay.
    }
  }

  private getAudioContext(): AudioContext | null {
    if (!this.browser || this.isMuted()) {
      return null;
    }
    try {
      if (!this.audioContext) {
        const Context = globalThis.AudioContext;
        if (!Context) {
          return null;
        }
        this.audioContext = new Context();
      }
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume().catch(() => undefined);
      }
      return this.audioContext;
    } catch {
      return null;
    }
  }
}
