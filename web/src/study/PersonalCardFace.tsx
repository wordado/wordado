import type { RunSnapshot, StudyRun } from '@wordado/client-data'
import { useClientSnapshot } from '@wordado/client-data'
import type { CardItem, CardRegister } from '@wordado/core'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { languageInSentence, useT, type MessageKey } from '../i18n/i18n'
import { CardRatings } from './CardRatings'
import { promptFollowsMistake } from './mistakePrompt'

const REGISTER_KEY: Readonly<Record<CardRegister, MessageKey>> = {
  formal: 'cards.register.formal',
  neutral: 'cards.register.neutral',
  informal: 'cards.register.informal',
}

/**
 * A personal card as a flashcard (S3–S5). A phrase shows its meaning, then the English and its details; an error shows
 * its prompt, then the answer first, with the old mistake marked wrong. Every card text is a React text node: the
 * learner's own words are never HTML or Markdown (INV13).
 */
export function PersonalCardFace(props: { readonly run: StudyRun; readonly snapshot: RunSnapshot; readonly item: CardItem; readonly frame: (children: ReactNode) => ReactNode }) {
  const { t, locale } = useT()
  const { corpus } = useClientSnapshot()
  const { run, snapshot, item } = props
  const content = item.card.content
  const target = corpus?.target ?? 'en'
  const answerId = useId()
  const answer = useRef<HTMLDivElement>(null)
  // The "Show answer" button that had focus unmounts on reveal; the answer takes focus instead, so a screen reader reads it.
  useEffect(() => {
    if (snapshot.phase === 'revealed') answer.current?.focus()
  }, [snapshot.phase, item])
  const revealed = snapshot.phase !== 'prompt'
  const followsMistake = content.type === 'error' && promptFollowsMistake(content)

  return (
    <>
      {props.frame(
        content.type === 'phrase' ? (
          <>
            <p className="prompt-text">{content.meaning}</p>
            {!revealed && <p className="instruction">{t('cards.face.sayInEnglish', { language: languageInSentence(target, locale) })}</p>}
            {revealed && (
              <div className="revealed" role="region" ref={answer} tabIndex={-1} aria-labelledby={answerId}>
                <p className="prompt-text" id={answerId} lang={target}>
                  {content.text}
                </p>
                {content.example !== undefined && (
                  <p className="example" lang={target}>
                    {content.example}
                  </p>
                )}
                {content.collocations !== undefined && content.collocations.length > 0 && (
                  <p className="note">
                    <span className="card-detail-label">{t('cards.face.collocations')}: </span>
                    <span lang={target}>{content.collocations.join(', ')}</span>
                  </p>
                )}
                {content.register !== undefined && (
                  <p className="note">
                    <span className="card-detail-label">{t('cards.tone')}: </span>
                    {t(REGISTER_KEY[content.register])}
                  </p>
                )}
                {content.note !== undefined && (
                  <p className="note">
                    <span className="card-detail-label">{t('cards.face.note')}: </span>
                    {content.note}
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            {followsMistake && !revealed && <p className="instruction">{t('cards.face.fixIt')}</p>}
            {followsMistake ? (
              <p className="prompt-text card-mistake is-wrong" lang={target}>
                <span className="visually-hidden">{t('cards.face.incorrect')} </span>
                {content.prompt}
              </p>
            ) : (
              <p className="prompt-text">{content.prompt}</p>
            )}
            {revealed && (
              <div className="revealed" role="region" ref={answer} tabIndex={-1} aria-labelledby={answerId}>
                <p className="prompt-text" id={answerId} lang={target}>
                  {content.answer}
                </p>
                {content.alsoAccepted !== undefined && content.alsoAccepted.length > 0 && (
                  <p className="note">
                    <span className="card-detail-label">{t('cards.face.alsoAccepted')}: </span>
                    <span lang={target}>{content.alsoAccepted.join(', ')}</span>
                  </p>
                )}
                {content.mistake !== undefined && !followsMistake && (
                  <p className="note card-mistake is-wrong" lang={target}>
                    <span className="visually-hidden">{t('cards.face.incorrect')} </span>
                    {content.mistake}
                  </p>
                )}
                {content.rule !== undefined && (
                  <p className="note">
                    <span className="card-detail-label">{t('cards.face.rule')}: </span>
                    {content.rule}
                  </p>
                )}
                {content.example !== undefined && (
                  <p className="example" lang={target}>
                    {content.example}
                  </p>
                )}
                {content.note !== undefined && (
                  <p className="note">
                    <span className="card-detail-label">{t('cards.face.note')}: </span>
                    {content.note}
                  </p>
                )}
              </div>
            )}
          </>
        ),
      )}
      <CardRatings run={run} snapshot={snapshot} />
    </>
  )
}
