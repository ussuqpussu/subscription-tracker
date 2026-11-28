import { BellIcon } from './icons'
import styles from './HomeHeader.module.css'
import { SearchField } from './SearchField'

interface HomeHeaderProps {
  query: string
  onQueryChange: (value: string) => void
  /** Сколько платежей просрочено: число на колокольчике. */
  badge: number
  onBellClick: () => void
}

/** Верх главной в стиле «bank»: поиск по подпискам и колокольчик со счётчиком просрочек. */
export function HomeHeader({ query, onQueryChange, badge, onBellClick }: HomeHeaderProps) {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <div className={styles.search}>
          <SearchField value={query} onChange={onQueryChange} placeholder="Поиск подписок" />
        </div>
        <button
          type="button"
          className={styles.bell}
          aria-label={badge > 0 ? `Уведомления, просрочено: ${badge}` : 'Уведомления'}
          onClick={onBellClick}
        >
          <BellIcon />
          {badge > 0 && (
            <span className={`tabular ${styles.badge}`} aria-hidden="true">
              {badge > 99 ? '99+' : badge}
            </span>
          )}
        </button>
      </div>
    </header>
  )
}
