import type { BattleState } from '../shared';

/** The one rule for whether a gadget press counts, shared by the button and the keys. */
export function canUseGadget(battle: BattleState | null): boolean {
  return (
    !!battle &&
    battle.subPhase === 'minigame' &&
    !battle.paused &&
    battle.gadgetChargesLeft > 0 &&
    battle.gadgetActiveMs <= 0
  );
}
