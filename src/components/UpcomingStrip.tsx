import type { Subscription } from '../types'
import { getDaysUntil, getDueDate } from '../utils/dateUtils'
import { formatDate, formatDueText, formatMoney } from '../utils/format'
import { getLamp, isActive, sortSubscriptions } from '../utils/subscriptionUtils'
import { Amount } from './Amount'
import { Logo } from './Logo'
import styles from './UpcomingStrip.module.css'

/** Столько плиток в ленте, дальше — кнопка «Все». */
const MAX_TILES = 8

interface UpcomingStripProps {
  subscriptions: readonly Subscription[]
  today: Date
  hidden: boolean
  onOpen: (subscription: Subscription) => void
  onShowAll: () => void
}

/** Лента «Скоро спишется»: ближайшие платежи плитками, просроченные подсвечены красным. */
export function UpcomingStrip({ subscriptions, today, hidden, onOpen, onShowAll }: UpcomingStripProps) {
  const items = sortSubscriptions(subscriptions.filter(isActive), today).slice(0, MAX_TILES)
  if (items.length === 0) return null

  return (
    <section className={styles.card} aria-labelledby="upcoming-title">
      <div className={styles.header}>
        <h2 id="upcoming-title" className={styles.title}>
          Скоро спишется
        </h2>
        <button type="button" className={styles.all} onClick={onShowAll}>
          Все
        </button>
      </div>
      <ul className={styles.strip}>
        {items.map((item) => {
          const due = getDueDate(item)
          const days = getDaysUntil(due, today)
          const lamp = getLamp(item, today)
          const when = Math.abs(days) <= 1 ? formatDueText(days) : formatDate(due, today)
          return (
            <li key={item.id}>
              <button
                type="button"
                className={styles.tile}
                data-lamp={lamp}
                aria-label={`${item.name}, ${formatDueText(days)}, ${hidden ? 'сумма скрыта' : formatMoney(item.price, item.currency)}. Открыть`}
                onClick={() => onOpen(item)}
              >
                <Logo subscription={item} />
                <span className={styles.text}>
                  <span className={styles.name}>{item.name}</span>
                  <span className={`tabular ${styles.meta}`}>
                    {when} · <Amount amount={item.price} currency={item.currency} hidden={hidden} />
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
