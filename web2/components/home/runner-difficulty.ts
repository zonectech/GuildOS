/** One campus-run stage lasts 12 seconds; speed and spacing stop changing at stage 8. */
export function runnerDifficulty(seconds: number, sceneWidth: number) {
  const stage = Math.min(8, Math.floor(Math.max(0, seconds) / 12) + 1);
  const progress = (stage - 1) / 7;
  return {
    stage,
    speed: sceneWidth * (0.36 + 0.42 * progress),
    // The jump lasts about 0.73 seconds. Leave recovery time even at the hardest stage.
    minGapSeconds: 1.55 - 0.42 * progress,
    gapVariationSeconds: 0.5 - 0.25 * progress,
    tallChance: 0.3 + 0.55 * progress,
  };
}