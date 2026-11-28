import type { MenuItem } from './MoreMenu'
import { ChevronRightIcon } from './icons'
import styles from './MoreView.module.css'

interface MoreViewProps {
  items: readonly MenuItem[]
}

/** Раздел «Ещё» в стиле «bank»: те же пункты, что в меню под аватаром старого оформления. */
export function MoreView({ items }: MoreViewProps) {
  const regular = items.filter((item) => !item.destructive)
  const destructive = items.filter((item) => item.destructive)

  const renderGroup = (group: readonly MenuItem[]) => (
    <ul className={styles.group}>
      {group.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className={styles.row}
            data-destructive={item.destructive === true}
            disabled={item.disabled}
            onClick={item.onSelect}
          >
            <span className={styles.icon} aria-hidden="true">
              {item.icon}
            </span>
            <span className={styles.label}>{item.label}</span>
            {!item.destructive && <ChevronRightIcon className={styles.chevron} />}
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    <section className={styles.view} aria-labelledby="more-title">
      <h1 id="more-title" className={styles.title}>
        Ещё
      </h1>
      {renderGroup(regular)}
      {destructive.length > 0 && renderGroup(destructive)}
    </section>
  )
}
