import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../cx';
import { Clip } from './Clip';
import { modalStack } from './modal-stack';
import { Seal } from './Seal';
import styles from './Modal.module.css';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** sheet 普通弹出层（夹回形针的纸）；notice 红头文件。 */
  variant?: 'sheet' | 'notice';
  /** normal 普通宽度；wide 电脑端与原整页内容等宽，手机端铺满屏幕。 */
  size?: 'normal' | 'wide';
  /** 在最上层时，电脑端按 Esc 交给老板键（进入老板模式），不关自己。遭遇弹窗用。 */
  allowBossKey?: boolean;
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

/** 打开前的焦点在哪里，关闭后还回去。楼层平面图的房间是 SVG 元素，也要能接住。 */
function focusedElement(): HTMLElement | SVGElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement || active instanceof SVGElement ? active : null;
}

/** 焦点不走出弹出层：Tab 绕回头尾，Shift+Tab 反过来。 */
function trapTab(dialog: HTMLElement | null, event: KeyboardEvent): void {
  if (!dialog) return;
  const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('disabled'),
  );
  if (items.length === 0) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * 键盘事件统一从这里分发：每次按键只交给栈顶的那一层。
 * 嵌套时一个 Esc 只关最上面那一层，不会连外层一起关。
 */
function onDocumentKeyDown(event: KeyboardEvent): void {
  const top = modalStack.top();
  if (top === undefined) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    top.onEscape();
  } else if (event.key === 'Tab') {
    top.onTab(event);
  }
}

let keyListening = false;

function listenKeys(): void {
  if (keyListening) return;
  keyListening = true;
  document.addEventListener('keydown', onDocumentKeyDown);
}

/** 锁滚动按计数做：全部弹出层都关掉才恢复原来的 overflow，内层关掉时外层仍然锁着。 */
let scrollLocks = 0;
let savedOverflow = '';

function lockBodyScroll(): void {
  if (scrollLocks === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
}

function unlockBodyScroll(): void {
  scrollLocks -= 1;
  if (scrollLocks === 0) {
    document.body.style.overflow = savedOverflow;
  }
}

/**
 * 弹出层。Esc、点遮罩、点「×」都会调用 onClose。
 * 打开时焦点移进弹出层，关闭后回到原来的位置，打开期间页面不滚动。
 * 可以嵌套：只有最上面那一层响应 Esc 和焦点陷阱，内层关掉后外层仍然锁滚动、焦点回到外层。
 */
export function Modal({
  open,
  onClose,
  variant = 'sheet',
  size = 'normal',
  allowBossKey = false,
  title,
  children,
  footer,
  docNo,
  signer,
  date,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  /** 这一层在栈里的标识。 */
  const [token] = useState(() => Symbol('modal'));
  /** 最近一次按下是否落在遮罩上。 */
  const pressedOnBackdrop = useRef(false);

  // 让键盘回调总能拿到最新的 onClose，又不必因为 onClose 变化而重新打开弹出层
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const returnTo = focusedElement();
    modalStack.push({
      id: token,
      onEscape: () => onCloseRef.current(),
      onTab: (event) => trapTab(dialogRef.current, event),
      allowBossKey,
    });
    lockBodyScroll();
    listenKeys();
    // 焦点移动不能顺带滚动页面：图鉴的滚动位置要保持原样
    dialogRef.current?.focus({ preventScroll: true });

    return () => {
      modalStack.remove(token);
      unlockBodyScroll();
      returnTo?.focus({ preventScroll: true });
    };
  }, [open, token, allowBossKey]);

  if (!open) return null;

  const notice = variant === 'notice';
  const wide = size === 'wide';

  return createPortal(
    <div
      className={styles.overlay}
      onMouseDown={(e) => {
        pressedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        // 按下和松开都在遮罩上才算点遮罩：从纸上拖选文字、松手在遮罩上不关闭
        if (pressedOnBackdrop.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(styles.modal, wide && styles.wide, notice && styles.notice)}
      >
        {!notice && <Clip className={styles.clip} />}
        <button type="button" className={styles.close} onClick={onClose} aria-label="关闭">
          ×
        </button>

        {/* 内容在 body 里滚动；回形针和「×」钉在纸上，滚动时一直看得到 */}
        <div className={styles.body}>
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
      </div>
    </div>,
    document.body,
  );
}
