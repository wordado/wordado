import type { RunSnapshot, StudyRun } from '@wordado/client-data'
import { Grade } from '@wordado/core'
import { useId } from 'react'
import { useT } from '../i18n/i18n'
import { GRADE_LABEL } from '../labels'

const GRADES: readonly Grade[] = [Grade.Again, Grade.Hard, Grade.Good, Grade.Easy]

/**
 * The flashcard's action row, shared by a corpus word's card and a personal card: "Show answer" before the reveal,
 * then the four self-ratings. The keys 1–4 and Space are handled page-wide (RunView, keys.ts).
 */
export function CardRatings(props: { readonly run: StudyRun; readonly snapshot: RunSnapshot }) {
  const { t } = useT()
  const { run, snapshot } = props
  const rateLabelId = useId()
  return (
    <div className="study-actions">
      {snapshot.phase === 'prompt' ? (
        <button type="button" className="button primary study-main" onClick={() => run.reveal()}>
          {t('study.reveal')}
        </button>
      ) : (
        <div className="ratings" role="group" aria-labelledby={rateLabelId}>
          <p id={rateLabelId}>{t('study.rateLabel')}</p>
          {GRADES.map((grade) => (
            <button key={grade} type="button" className={`rating rating-${grade}`} onClick={() => void run.rate(grade)}>
              <span className="option-key" aria-hidden="true">
                {grade}
              </span>{' '}
              {t(GRADE_LABEL[grade])}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
