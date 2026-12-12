import { Player } from '../models/player';
import { ScoreCalculatorService } from './score-calculator.service';

describe('ScoreCalculatorService', () => {
  const service = new ScoreCalculatorService();
  const player = (
    id: string,
    role: Player['role'],
    closestDistanceMeters: number | null = null
  ): Player => ({
    id,
    nickname: id,
    avatarStyle: 'adventurer',
    avatarSeed: id,
    isHost: false,
    role,
    position: null,
    closestPosition: null,
    closestDistanceMeters,
    pathHistory: [],
    roundScore: 0,
    totalScore: 0
  });

  it('awards the seeker winner and scores the hider by survival time', () => {
    const scores = service.calculateRoundScores(
      [
        player('winner', 'SEEKER', 18),
        player('other-seeker', 'SEEKER', 125),
        player('hider', 'HIDER')
      ],
      {
        type: 'SEEKER_FOUND',
        winnerId: 'winner',
        remainingSeekSeconds: 30,
        totalSeekSeconds: 180
      }
    );

    expect(scores.get('winner')).toBe(1150);
    expect(scores.get('other-seeker')).toBe(275);
    expect(scores.get('hider')).toBe(600);
  });

  it('awards the exact-corner bonus when seeker and hider share the same image', () => {
    const scores = service.calculateRoundScores(
      [player('winner', 'SEEKER'), player('hider', 'HIDER')],
      {
        type: 'SEEKER_FOUND',
        winnerId: 'winner',
        remainingSeekSeconds: 30,
        totalSeekSeconds: 180,
        hiderImageId: 'same-image',
        seekerImageId: 'same-image'
      }
    );
    const differentCornerScores = service.calculateRoundScores(
      [player('winner', 'SEEKER'), player('hider', 'HIDER')],
      {
        type: 'SEEKER_FOUND',
        winnerId: 'winner',
        remainingSeekSeconds: 30,
        totalSeekSeconds: 180,
        hiderImageId: 'hider-image',
        seekerImageId: 'seeker-image'
      }
    );

    expect(scores.get('winner')).toBe(1450);
    expect(differentCornerScores.get('winner')).toBe(1150);
  });

  it('awards the timeout stealth bonus only when every seeker stayed at least 100m away', () => {
    const stealthScores = service.calculateRoundScores(
      [player('seeker', 'SEEKER', null), player('hider', 'HIDER')],
      { type: 'HIDER_SURVIVED' }
    );
    const closeScores = service.calculateRoundScores(
      [player('seeker', 'SEEKER', 99.4), player('hider', 'HIDER')],
      { type: 'HIDER_SURVIVED' }
    );

    expect(stealthScores.get('hider')).toBe(1250);
    expect(stealthScores.get('seeker')).toBe(0);
    expect(closeScores.get('hider')).toBe(1000);
    expect(closeScores.get('seeker')).toBe(401);
  });

  it('scores all seekers by their closest distance when the hider survives', () => {
    const scores = service.calculateRoundScores(
      [player('seeker', 'SEEKER', 75.4), player('hider', 'HIDER')],
      { type: 'HIDER_SURVIVED' }
    );

    expect(scores.get('seeker')).toBe(425);
  });
});
