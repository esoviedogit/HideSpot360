import { Injectable } from '@angular/core';
import { Player } from '../models/player';

export type RoundScoreOutcome =
  | {
      type: 'SEEKER_FOUND';
      winnerId: string;
      remainingSeekSeconds: number;
      totalSeekSeconds: number;
      hiderImageId?: string | null;
      seekerImageId?: string | null;
    }
  | { type: 'HIDER_SURVIVED' };

@Injectable({ providedIn: 'root' })
export class ScoreCalculatorService {
  calculateRoundScores(players: Player[], outcome: RoundScoreOutcome): Map<string, number> {
    const scores = new Map(players.map((player) => [player.id, 0]));
    const seekers = players.filter((player) => player.role === 'SEEKER');
    const hider = players.find((player) => player.role === 'HIDER');

    if (outcome.type === 'SEEKER_FOUND') {
      const remainingSeconds = this.clamp(
        outcome.remainingSeekSeconds,
        0,
        outcome.totalSeekSeconds
      );
      const winner = seekers.find((player) => player.id === outcome.winnerId);
      if (winner) {
        const exactCornerBonus =
          outcome.hiderImageId !== null &&
          outcome.hiderImageId !== undefined &&
          outcome.hiderImageId.length > 0 &&
          outcome.seekerImageId === outcome.hiderImageId;
        scores.set(winner.id, 1000 + remainingSeconds * 5 + (exactCornerBonus ? 300 : 0));
      }

      for (const seeker of seekers) {
        if (seeker.id !== winner?.id) {
          scores.set(seeker.id, this.distanceScore(seeker.closestDistanceMeters, 400));
        }
      }

      if (hider) {
        scores.set(
          hider.id,
          Math.max(0, Math.round((outcome.totalSeekSeconds - remainingSeconds) * 4))
        );
      }
      return scores;
    }

    const isStealthBonus = !seekers.some(
      (seeker) =>
        seeker.closestDistanceMeters !== null && seeker.closestDistanceMeters < 100
    );
    if (hider) {
      scores.set(hider.id, 1000 + (isStealthBonus ? 250 : 0));
    }
    for (const seeker of seekers) {
      scores.set(seeker.id, this.distanceScore(seeker.closestDistanceMeters, 500));
    }
    return scores;
  }

  private distanceScore(distanceMeters: number | null, base: number): number {
    return distanceMeters === null || !Number.isFinite(distanceMeters)
      ? 0
      : Math.max(0, Math.round(base - distanceMeters));
  }

  private clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) {
      return min;
    }
    return Math.min(max, Math.max(min, value));
  }
}
