import type { ReactNode } from 'react'
import { tapHaptic } from '../utils/haptics'
import type { AppTab } from './BottomBar'
import { CalendarIcon, ChartIcon, EllipsisIcon, ListIcon, PlusIcon } from './icons'
import styles from './TabBar.module.css'

const LEFT: readonly { value: AppTab; label: string; icon: ReactNode }[] = [
  { value: 'home', label: 'Главная', icon: <ListIcon /> },
  { value: 'calendar', label: 'Платежи', icon: <CalendarIcon /> },
]
const RIGHT: readonly { value: AppTab; label: string; icon: ReactNode }[] = [
  { value: 'stats', label: 'Статистика', icon: <ChartIcon /> },
  { value: 'more', label: 'Ещё', icon: <EllipsisIcon /> },
]

interface TabBarProps {
  tab: AppTab
  /** Подписок нет: разделы с данными недоступны, остаются «+» и «Ещё». */
  empty: boolean
  onTabChange: (tab: AppTab) => void
  onAdd: () => void
}

/** Нижняя панель в стиле «bank»: непрозрачная, во всю ширину, «+» по центру. Выбранный раздел — цветом акцента. */
export function TabBar({ tab, empty, onTabChange, onAdd }: TabBarProps) {
  const select = (next: AppTab) => {
    if (next !== tab) tapHaptic()
    onTabChange(next)
  }

  const renderTab = (item: (typeof LEFT)[number]) => (
    <button
      key={item.value}
      type="button"
      className={styles.tab}
      aria-current={tab === item.value && !(empty && item.value !== 'more') ? 'page' : undefined}
      disabled={empty && item.value !== 'more'}
      onClick={() => select(item.value)}
    >
      {item.icon}
      <span className={styles.label}>{item.label}</span>
    </button>
  )

  return (
    <nav className={styles.bar} aria-label="Разделы">
      <div className={styles.inner}>
        {LEFT.map(renderTab)}
        <div className={styles.center}>
          <button type="button" className={styles.add} aria-label="Добавить подписку" onClick={onAdd}>
            <PlusIcon />
          </button>
        </div>
        {RIGHT.map(renderTab)}
      </div>
    </nav>
  )
}
