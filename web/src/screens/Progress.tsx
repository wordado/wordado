import { useClientSnapshot } from '@wordado/client-data'
import type { CardDeckRow } from '@wordado/client-data'
import { deckLabel, type MasteryTier } from '@wordado/core'
import { Layers, Pencil, TriangleAlert } from 'lucide-react'
import { TierBar } from '../app/TierBar'
import { useT } from '../i18n/i18n'
import { TIER_LABEL } from '../labels'

const TIERS: readonly MasteryTier[] = ['new', 'learning', 'young', 'mature']

function TierTiles({ tiers }: { tiers: Readonly<Record<MasteryTier, number>> }) {
  const { t } = useT()
  return (
    <dl className="tiers">
      {TIERS.map((tier) => (
        <div key={tier} className={`tier tier-${tier}`}>
          <dt>
            <span className="tier-swatch" aria-hidden="true" />
            {t(TIER_LABEL[tier])}
          </dt>
          <dd>{tiers[tier]}</dd>
        </div>
      ))}
    </dl>
  )
}

const rowKey = (row: CardDeckRow): string => (row.kind === 'deck' ? `deck:${row.deck}` : row.kind)

/** The four metrics of spec §8.3, with motivation kept apart from learning. */
export function Progress() {
  const { t } = useT()
  const { progress, xp } = useClientSnapshot()
  if (!progress) return null
  const sum = (tiers: Readonly<Record<MasteryTier, number>>) => TIERS.reduce((n, tier) => n + tiers[tier], 0)
  const total = sum(progress.tiers)
  const { cards } = progress
  return (
    <section className="progress" aria-labelledby="progress-title">
      <h1 id="progress-title">{t('progress.title')}</h1>

      <div className="progress-main">
        <section className="panel progress-words" aria-labelledby="tiers">
          <div className="panel-head">
            <h2 id="tiers">{t('progress.tiers')}</h2>
            <p className="note">{t('progress.total', { count: total })}</p>
          </div>
          {/* The tiles below carry the numbers; the bar is their picture, one green from new to mature. */}
          <TierBar tiers={progress.tiers} hidden />
          <TierTiles tiers={progress.tiers} />
        </section>

        {cards !== null && (
          <section className="panel progress-cards" aria-labelledby="card-tiers">
            <div className="panel-head">
              <h2 id="card-tiers">{t('progress.cards')}</h2>
              <p className="note">{t('progress.total', { count: sum(cards.tiers) })}</p>
            </div>
            <TierBar tiers={cards.tiers} hidden />
            <TierTiles tiers={cards.tiers} />
          </section>
        )}

        <section className="panel" aria-labelledby="levels">
          <h2 id="levels">{t('progress.levels')}</h2>
          <ul className="levels">
            {Object.entries(progress.levels).map(([level, completion]) => {
              const summary =
                completion.kind === 'skipped' ? t('path.skipped') : t('path.levelProgress', { mature: completion.mature, live: completion.live })
              return (
                <li key={level} className="level-row">
                  <span className="level-code">{level}</span>
                  <div className="level-progress">
                    {completion.kind !== 'skipped' && (
                      <div
                        className="bar is-leaf"
                        role="progressbar"
                        aria-label={`${level}: ${summary}`}
                        aria-valuemin={0}
                        aria-valuemax={completion.live}
                        aria-valuenow={completion.mature}
                      >
                        <span style={{ width: `${completion.live > 0 ? (100 * completion.mature) / completion.live : 0}%` }} />
                      </div>
                    )}
                    <p className="note">{summary}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        {cards !== null && (
          <section className="panel progress-decks" aria-labelledby="decks">
            <h2 id="decks">{t('progress.decks')}</h2>
            <ul className="levels">
              {cards.decks.map((row) => {
                const name = row.kind === 'own' ? t('cards.ownCards') : row.kind === 'mistakes' ? t('cards.mistakeHunt') : deckLabel(row.deck)
                const summary = t('progress.deckProgress', { mature: row.mature, total: row.total })
                return (
                  <li key={rowKey(row)} className="level-row deck-row">
                    <span className={`theme-icon${row.kind === 'mistakes' ? ' is-amber' : ''}`}>
                      {row.kind === 'own' ? <Pencil size={24} aria-hidden="true" /> : row.kind === 'mistakes' ? <TriangleAlert size={24} aria-hidden="true" /> : <Layers size={24} aria-hidden="true" />}
                    </span>
                    <div className="level-progress">
                      {row.kind === 'deck' && row.inDailyStudy && (
                        <p className="theme-active">
                          <span aria-hidden="true">✓ </span>
                          {t('themes.active')}
                        </p>
                      )}
                      <h3>{name}</h3>
                      <div className="bar is-leaf" role="progressbar" aria-label={`${name}: ${summary}`} aria-valuemin={0} aria-valuemax={row.total} aria-valuenow={row.mature}>
                        <span style={{ width: `${row.total > 0 ? (100 * row.mature) / row.total : 0}%` }} />
                      </div>
                      <p className="note">{summary}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>

      <div className="progress-side">
        <section className="panel progress-retention" aria-labelledby="retention">
          <h2 id="retention">{t('progress.retention')}</h2>
          {progress.retention === null ? (
            <p className="stat">{t('progress.retentionNone')}</p>
          ) : (
            <>
              <p className="hero-figure">{Math.round(progress.retention * 100)}%</p>
              <p>{t('progress.retentionPeriod')}</p>
            </>
          )}
          <p className="note">{t('progress.retentionHint')}</p>
        </section>

        <section className="panel" aria-labelledby="motivation">
          <h2 id="motivation">{t('progress.motivation')}</h2>
          <dl className="stat-tiles">
            <div className="stat-tile is-streak">
              <dt>{t('progress.streak')}</dt>
              <dd>{t('progress.streakDays', { count: progress.streak.length })}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('progress.freezesLeft')}</dt>
              <dd>{progress.streak.freezesLeft}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('progress.xpToday')}</dt>
              <dd>{xp.today}</dd>
            </div>
            <div className="stat-tile">
              <dt>{t('progress.xpTotal')}</dt>
              <dd>{xp.total}</dd>
            </div>
          </dl>
        </section>
      </div>
    </section>
  )
}
