import { hasAuthority, type AuthorityMode } from '../schemas/authority';
import type { GovernedAction, Reversibility } from '../schemas/governed-action';
import type { SituationalPerception } from '../schemas/situational-view';

/** How the server treats a request, whatever the agent says about its own action. */
export interface RiskAssessment {
  reversibility: Reversibility;
  requiredAuthority: AuthorityMode;
  /** What the person should notice, in plain words. Never contains agent text. */
  warnings: string[];
}

/**
 * The agent describes its own action, so it can raise the risk but not lower it.
 *
 * @param confirmedReversible Whether the operator, not the agent, says that
 *   this action can be undone. Otherwise it counts as irreversible.
 */
export function assessRisk(
  action: GovernedAction,
  { view, scope }: SituationalPerception,
  confirmedReversible: boolean,
): RiskAssessment {
  const warnings: string[] = [];

  const reversibility = confirmedReversible ? action.reversibility : 'irreversible';
  if (reversibility !== action.reversibility) {
    warnings.push(`The agent says this is ${action.reversibility.replaceAll('_', ' ')}. Nobody has confirmed that, so it is treated as irreversible.`);
  }

  let requiredAuthority: AuthorityMode = hasAuthority(action.requiredAuthority, 'approve') ? action.requiredAuthority : 'approve';
  if ([action.action.safety?.riskLevel, scope.riskLevel, view.scope.riskLevel].includes('critical')) {
    requiredAuthority = 'override';
    warnings.push('The agent calls the risk critical. Approving takes override authority.');
  }

  if (view.unknowns.length === 0) warnings.push('The agent lists nothing that it does not know. Ask yourself what could be missing.');
  if (action.alternatives.length === 0) warnings.push('The agent names no alternatives.');
  if (Math.max(view.confidence, action.actionConfidence) >= 0.99) warnings.push('The agent claims to be certain. That is rarely true.');
  return { reversibility, requiredAuthority, warnings };
}

/**
 * The action as the server judges it: for display and for checking the rules.
 * Hash and execute the original action, not this one.
 */
export function applyAssessment(action: GovernedAction, assessment: RiskAssessment): GovernedAction {
  return { ...action, reversibility: assessment.reversibility, requiredAuthority: assessment.requiredAuthority };
}
