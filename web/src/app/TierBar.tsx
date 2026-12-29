import type { MasteryTier } from '@wordado/core'
import type { ReactElement } from 'react'
import { useT } from '../i18n/i18n'
import { TIER_LABEL } from '../labels'

const TIERS: readonly MasteryTier[] = ['new', 'learning', 'young', 'mature']

/** The stacked bar of the four stages, one green from new to mature. */
export function TierBar(props: {
  readonly tiers: Readonly<Record<MasteryTier, number>>
  readonly label?: string
  readonly hidden?: boolean
  readonly className?: string
}): ReactElement {
  const { t } = useT()
  const naming = props.hidden ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': props.label }
  return (
    <div className={props.className ? `tier-bar ${props.className}` : 'tier-bar'} {...naming}>
      {TIERS.filter((tier) => props.tiers[tier] > 0).map((tier) => (
        <span
          key={tier}
          className={`tier-${tier}`}
          style={{ flexGrow: props.tiers[tier] }}
          data-tip={`${t(TIER_LABEL[tier])}: ${props.tiers[tier]}`}
        />
      ))}
    </div>
  )
}
