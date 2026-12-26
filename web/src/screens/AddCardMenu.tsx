import { ChevronDown, FileUp, Plus, Quote, TriangleAlert } from 'lucide-react'
import type { ReactElement } from 'react'
import { usePopover } from '../app/usePopover'
import { useT } from '../i18n/i18n'

export interface AddCardMenuProps {
  onAdd(type: 'phrase' | 'error'): void
  onImport(): void
}

/** The library page's Add button: write a phrase, write a mistake, or import a deck file. Built like the tile menu. */
export function AddCardMenu(props: AddCardMenuProps): ReactElement {
  const { t } = useT()
  const { open, close, root, trigger, onKeyDown, triggerProps, panelId } = usePopover()
  return (
    <div className="word-menu cards-add" ref={root} onKeyDown={onKeyDown}>
      <button ref={trigger} type="button" className="button cards-add-button" aria-label={t('cards.add')} {...triggerProps}>
        <Plus aria-hidden="true" size={20} />
        <span className="cards-add-text">{t('cards.add')}</span>
        <ChevronDown className="cards-add-chevron" aria-hidden="true" size={16} />
      </button>
      {open && (
        <div className="popover-panel menu-panel" id={panelId}>
          <button
            type="button"
            onClick={() => {
              close()
              props.onAdd('phrase')
            }}
          >
            <Quote aria-hidden="true" size={18} />
            {t('cards.add.phrase')}
          </button>
          <button
            type="button"
            onClick={() => {
              close()
              props.onAdd('error')
            }}
          >
            <TriangleAlert className="menu-icon-mistake" aria-hidden="true" size={18} />
            {t('cards.add.mistake')}
          </button>
          <button
            type="button"
            onClick={() => {
              close()
              props.onImport()
            }}
          >
            <FileUp aria-hidden="true" size={18} />
            {t('cards.add.import')}
          </button>
        </div>
      )}
    </div>
  )
}
