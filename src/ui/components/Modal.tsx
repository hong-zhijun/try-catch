import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../cx';
import { Clip } from './Clip';
import { Seal } from './Seal';
import styles from './Modal.module.css';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** sheet 普通弹出层（夹回形针的纸）；notice 红头文件。 */
  variant?: 'sheet' | 'notice';
  title: string;
  children?: ReactNode;
  /** 按钮区，靠右排列。 */
  footer?: ReactNode;
  /** notice 专用：文号。 */
  docNo?: string;
  /** notice 专用：落款。 */
  signer?: string;
  /** notice 专用：落款日期。 */
  date?: string;
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * 弹出层。Esc、点遮罩、点「×」都会调用 onClose。
 * 打开时焦点移进弹出层，关闭后回到原来的位置，打开期间页面不滚动。
 */
export function Modal({
  open,
  onClose,
  variant = 'sheet',
  title,
  children,
  footer,
  docNo,
  signer,
  date,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // 让事件监听总能拿到最新的 onClose，又不必因为 onClose 变化而重新打开弹出层
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialog) {
        // 焦点不走出弹出层
        const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          (el) => !el.hasAttribute('disabled'),
        );
        if (items.length === 0) {
          e.preventDefault();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      returnTo?.focus();
    };
  }, [open]);

  if (!open) return null;

  const notice = variant === 'notice';

  return createPortal(
    <div
      className={styles.overlay}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(styles.modal, notice && styles.notice)}
      >
        {!notice && <Clip className={styles.clip} />}
        <button type="button" className={styles.close} onClick={onClose} aria-label="关闭">
          ×
        </button>

        {notice ? (
          <>
            <div className={styles.head}>Try Catch 有限公司文件</div>
            {docNo && <div className={styles.docno}>{docNo}</div>}
            <h4 id={titleId}>{title}</h4>
          </>
        ) : (
          <h3 id={titleId}>{title}</h3>
        )}

        {children}

        {(signer || date) && (
          <div className={styles.sign}>
            {signer}
            <br />
            {date && <span className="num">{date}</span>}
            <span className={styles.signSeal}>
              <Seal text="登记处" />
            </span>
          </div>
        )}

        {footer && <div className={styles.foot}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
