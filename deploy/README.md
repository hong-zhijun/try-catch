# Try Catch 部署说明（v0.3）

写给负责人。按顺序做，命令可以直接复制。

- 服务跑在服务器的 `127.0.0.1:8790`，前端页面和 `/api` 接口都由同一个 Node 进程提供。
- 外部访问由 nginx 负责 HTTPS，nginx 反代到 8790。
- 下面的命令假设：Ubuntu / Debian 系 Linux（64 位），有 sudo 权限，域名已经解析到这台服务器。
- 代码放在 `/opt/try-catch`，数据库在 `/opt/try-catch/data/`。

---

## 1. 服务器要求

- Linux（x86_64），能访问外网（安装 Node 和 npm 包）。
- Node.js 22。用 NodeSource 装到系统里，systemd 服务才能找到 `node`：

  ```bash
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs git
  node -v    # 应显示 v22.x
  ```

  用 nvm 装也可以，但 node 只在那个用户下可用，systemd 找不到。那样要把 `try-catch.service` 里的 `ExecStart` 改成 node 的绝对路径。
- git。
- 只有当 npm 下载不到 better-sqlite3 的预编译包时才需要编译工具：`sudo apt-get install -y build-essential python3`。

## 2. 拿代码

推荐在服务器上直接 `git clone`：

```bash
sudo mkdir -p /opt/try-catch
sudo git clone <你的仓库地址> /opt/try-catch
```

备选：在本地执行 `npm run build` 后，只把 `dist/`、`dist-server/`、`package.json`、`package-lock.json` 上传到 `/opt/try-catch`，然后到第 3 节执行 `npm ci --omit=dev`（不执行 `npm run build`）。

## 3. 创建运行用户，安装依赖，构建

服务用单独的 `trycatch` 用户运行（只做一次）：

```bash
sudo useradd --create-home --shell /usr/sbin/nologin trycatch
sudo chown -R trycatch:trycatch /opt/try-catch
```

以后的 npm 命令都以 `trycatch` 用户执行，在 `/opt/try-catch` 里：

```bash
cd /opt/try-catch
sudo -u trycatch npm ci
sudo -u trycatch npm run build
```

`npm run build` 生成两份产物：`dist/`（前端页面）和 `dist-server/`（服务端）。

如果用的是第 2 节的备选方式（上传了构建产物），第三步改成只执行 `sudo -u trycatch npm ci --omit=dev`，不要执行 `npm run build`。

## 4. 注册 systemd 服务

```bash
sudo cp /opt/try-catch/deploy/try-catch.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now try-catch
sudo systemctl status try-catch --no-pager
curl -s http://127.0.0.1:8790/api/health
```

`curl` 应返回 `{"ok":true,"version":"0.3.0",...}`。

查看日志：`journalctl -u try-catch -f`（Ctrl+C 退出）。正常启动时日志里有一行：`try-catch server v0.3.0 listening on :8790 (db: data/try-catch.db, static: dist)`。

可以在 `try-catch.service` 的 `Environment=` 里加下面这些变量（不加就用默认值，路径相对于 `/opt/try-catch`）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8790` | 监听端口 |
| `DB_PATH` | `data/try-catch.db` | 数据库文件 |
| `STATIC_DIR` | `dist` | 前端页面目录（设为空字符串则不提供页面） |
| `BACKUP_DIR` | `data/backups` | 备份目录 |

改完 `.service` 文件后执行 `sudo systemctl daemon-reload && sudo systemctl restart try-catch`。

## 5. nginx 反向代理和 HTTPS

```bash
sudo apt-get install -y nginx certbot
sudo cp /opt/try-catch/deploy/nginx.conf.example /etc/nginx/sites-available/try-catch
sudo ln -sf /etc/nginx/sites-available/try-catch /etc/nginx/sites-enabled/try-catch
sudo rm -f /etc/nginx/sites-enabled/default
sudo mkdir -p /var/www/html
```

1. 编辑 `/etc/nginx/sites-available/try-catch`，把所有 `your.domain.example` 换成你的域名。
2. **第一次部署**：证书还没有，`nginx -t` 会因为找不到证书文件而失败。先把文件里第二个 `server { ... }` 块（带 `listen 443 ssl` 的那一整块）每一行前面加 `#` 注释掉，然后：

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot certonly --webroot -w /var/www/html -d 你的域名
   ```

3. 证书申请成功后，取消注释那一段，再执行：

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

4. 在浏览器打开 `https://你的域名/`，应能看到游戏页面；`https://你的域名/api/health` 应返回健康检查的 JSON。

证书由 certbot 自动续期，续期走的是 webroot 方式，所以 80 端口那段 `/.well-known/acme-challenge/` 不能删。测试续期：`sudo certbot renew --dry-run`。

## 6. 备份与恢复

- 自动备份：每天 04:00 备份到 `/opt/try-catch/data/backups/`，文件名 `try-catch-YYYYMMDD.db`，只保留最近 7 份。时刻按 `server/config.ts` 里的 UTC+8 计算，和服务器系统时区无关。
- 手动备份：

  ```bash
  cd /opt/try-catch
  sudo -u trycatch npm run admin -- backup
  ```

  命令会打印备份文件的路径。

- 恢复（会丢掉备份时间之后的所有数据，操作前先确认要恢复哪一份）：

  ```bash
  cd /opt/try-catch
  ls data/backups                                   # 找到要恢复的备份文件
  sudo systemctl stop try-catch
  sudo -u trycatch mkdir -p data/broken
  sudo -u trycatch mv data/try-catch.db* data/broken/   # 数据库连同 -wal、-shm 一起挪走留底
  sudo -u trycatch cp data/backups/try-catch-YYYYMMDD.db data/try-catch.db   # YYYYMMDD 换成日期
  sudo systemctl start try-catch
  ```

  为什么要一起挪 `-wal`、`-shm`：数据库是 WAL 模式，这两个文件是它的配套文件。如果只覆盖主文件、留下旧的 `-wal`，旧的改动会被接到备份后面，数据就乱了。备份文件本身已经包含全部数据，恢复时不需要这两个文件。

  恢复后检查：`sudo -u trycatch npm run admin -- info` 能打印表结构版本和创建时间。确认没问题后，`data/broken/` 里的旧数据库可以自己删除。

## 7. 运维命令

在 `/opt/try-catch` 里以 `trycatch` 用户执行：

```bash
sudo -u trycatch npm run admin -- info     # 数据库路径、表结构版本、创建时间
sudo -u trycatch npm run admin -- backup   # 立刻备份一次，打印备份文件路径
```

### 用户管理（C2 起）

在 `/opt/try-catch` 里以 `trycatch` 用户执行：

```bash
cd /opt/try-catch
sudo -u trycatch npm run admin -- list-users                       # 列出用户：编号、用户名、注册时间、最后在线、存档版本、收藏数量
sudo -u trycatch npm run admin -- reset-password 用户名 新密码      # 重置密码（至少 6 位），这个人所有设备都要重新登录
sudo -u trycatch npm run admin -- delete-user 用户名 --yes        # 删除用户和他的存档；不加 --yes 只提示，不删除
```

- 用户名不区分大小写，和注册时一样。
- 命令行里的密码会留在 shell 历史里，用完可以执行 `history -c` 清掉当前会话的记录。
- 玩家忘记密码，就用 `reset-password` 给他一个新密码，然后告诉他。
- 删除用户不可恢复。想先留底，先执行 `npm run admin -- backup`。

## 8. 更新版本

```bash
cd /opt/try-catch
sudo -u trycatch git pull
sudo -u trycatch npm ci
sudo -u trycatch npm run build
sudo systemctl restart try-catch
```

更新前建议先手动备份一次（见第 6 节）。
