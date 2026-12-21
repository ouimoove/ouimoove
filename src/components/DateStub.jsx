import { dateParts } from '../utils/helpers.js'
import styles from './DateStub.module.css'

// The OuiMoove signature: an event date drawn as a torn ticket stub,
// day above the perforation, month below it. Notches come from the global
// `.stub` mask (index.css).
export function DateStub({ date, className = '', size = 'md' }) {
  const { day, mon } = dateParts(date)
  if (!day) return null
  return (
    <span className={[styles.wrap, styles[size], className].join(' ')} aria-hidden="true">
      <span className={`${styles.stub} stub`}>
        <b>{day}</b>
        <small>{mon}</small>
      </span>
    </span>
  )
}
