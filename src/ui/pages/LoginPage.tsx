import { useState, type FormEvent } from 'react';
import { ApiError, isUnreachable } from '../../net/api';
import { account } from '../../net/services';
import { validatePassword, validateUserName } from '../../shared/api';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { TextField } from '../components/TextField';
import { cx } from '../cx';
import { navigate } from '../router';
import styles from './LoginPage.module.css';

type Mode = 'login' | 'register';

/** 没登录时唯一的页面：「入职登记」，登录和注册共用一张表（C2 3.5）。 */
export function LoginPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const registering = mode === 'register';

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    // 前端先查一遍，不合格的不发请求
    const trimmed = name.trim();
    const problem = validateUserName(trimmed) ?? validatePassword(password);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const req = { name: trimmed, password };
      if (registering) {
        await account.register(req);
      } else {
        await account.login(req);
      }
      // 登录后进工作台（U1 1.1）；成功后界面切到游戏，这个页面会被卸载
      navigate('/');
    } catch (caught) {
      setError(messageOf(caught));
      setBusy(false);
    }
  };

  return (
    <main className={styles.gate}>
      <section className={styles.sheet} aria-labelledby="login-title">
        <Clip className={styles.clip} />
        <h1 id="login-title" className={styles.title}>
          入职登记
        </h1>
        <p className={styles.motto}>{"try { catch('em all) }"}</p>

        <div className={styles.tabs} role="tablist" aria-label="登录或注册">
          <button
            type="button"
            role="tab"
            aria-selected={!registering}
            className={cx(styles.tab, !registering && styles.on)}
            onClick={() => switchMode('login')}
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={registering}
            className={cx(styles.tab, registering && styles.on)}
            onClick={() => switchMode('register')}
          >
            注册
          </button>
        </div>

        <form className={styles.form} onSubmit={submit}>
          <TextField
            label="用户名"
            name="name"
            autoComplete="username"
            placeholder={registering ? '1 到 8 个字，注册后不能改' : '1 到 8 个字'}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <TextField
            label="密码"
            name="password"
            type="password"
            autoComplete={registering ? 'new-password' : 'current-password'}
            placeholder="至少 6 位"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {error !== null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div className={styles.foot}>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? '提交中…' : registering ? '注册' : '登录'}
            </Button>
          </div>
        </form>
      </section>
    </main>
  );
}

/** 接口的错误文案直接给玩家看；网络不通用固定文案。 */
function messageOf(error: unknown): string {
  if (isUnreachable(error)) {
    return '连不上服务器，稍后再试';
  }
  if (error instanceof ApiError) {
    return error.message;
  }
  return '出了点问题，稍后再试';
}
