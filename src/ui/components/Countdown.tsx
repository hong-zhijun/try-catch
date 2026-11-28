import { useEffect, useRef, useState } from 'react';

export interface CountdownProps {
  /** 从这么多毫秒开始倒数（只在挂载时取一次；要重新倒数就换 key 重新挂载）。 */
  fromMs: number;
  /** 减到 0 时调用一次。 */
  onDone?: () => void;
}

/**
 * 倒数显示（C6，4.2、4.3，纯表现）：显示剩下的秒数，每秒减一，减到 0 停。
 * 用本地定时器，不读游戏时钟；服务器给的 expiresInMs 就是起点。
 */
export function Countdown({ fromMs, onDone }: CountdownProps) {
  const [leftMs, setLeftMs] = useState(fromMs);
  const doneRef = useRef(onDone);

  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      setLeftMs((ms) => Math.max(0, ms - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (leftMs === 0) {
      doneRef.current?.();
    }
  }, [leftMs]);

  return <span className="num">{Math.ceil(leftMs / 1000)}</span>;
}
