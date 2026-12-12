import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GameSoundService } from './game-sound.service';

describe('GameSoundService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('toggles mute and persists it in browser storage', () => {
    localStorage.removeItem('hidespot360-muted');
    TestBed.configureTestingModule({
      providers: [
        GameSoundService,
        { provide: PLATFORM_ID, useValue: 'browser' }
      ]
    });
    const service = TestBed.inject(GameSoundService);

    expect(service.isMuted()).toBeFalse();
    service.toggleMute();
    expect(service.isMuted()).toBeTrue();
    expect(localStorage.getItem('hidespot360-muted')).toBe('true');
  });

  it('does not fail on SSR or without AudioContext', () => {
    TestBed.configureTestingModule({
      providers: [
        GameSoundService,
        { provide: PLATFORM_ID, useValue: 'server' }
      ]
    });
    const service = TestBed.inject(GameSoundService);

    expect(() => service.playSonarPing(50)).not.toThrow();
    expect(() => service.playSpottedAlert()).not.toThrow();
    expect(() => service.playCaptureFanfare()).not.toThrow();
    expect(() => service.playCountdownTick()).not.toThrow();
    expect(() => service.stopSonar()).not.toThrow();
  });

  it('handles missing browser AudioContext safely', () => {
    TestBed.configureTestingModule({
      providers: [
        GameSoundService,
        { provide: PLATFORM_ID, useValue: 'browser' }
      ]
    });
    const service = TestBed.inject(GameSoundService);
    const originalContext = globalThis.AudioContext;
    try {
      Reflect.set(globalThis, 'AudioContext', undefined);
      expect(() => service.playSonarPing(150)).not.toThrow();
      expect(() => service.playSpottedAlert()).not.toThrow();
      expect(() => service.playCaptureFanfare()).not.toThrow();
      expect(() => service.playCountdownTick()).not.toThrow();
    } finally {
      Reflect.set(globalThis, 'AudioContext', originalContext);
    }
  });
});
