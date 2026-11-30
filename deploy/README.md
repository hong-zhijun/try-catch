# Try Catch 部署说明

和修仙游戏部署在同一台服务器（Debian 12 + 宝塔 + pm2），做法也一样：

- **推送 `main` 自动部署。** GitHub Actions 在 GitHub 的机器上跑测试、构建、打包，通过 SSH 传到服务器，再执行服务器上的部署脚本。
- **服务器上不拉代码、不构建、不用 `npm install`。** 包里已经带好数据库驱动。
- **只传有改动的文件。** 用 rsync 传到服务器上一直保留的 `upload/` 目录，断了能接着传，卡住会自动重试。第一次要传完整的包（约 22MB），以后每次只传改了的部分。
- 一个 Node 进程同时提供页面和 `/api` 接口，只监听 `127.0.0.1:8790`，由宝塔的 nginx 对外提供 HTTPS。
- 数据库是一个 SQLite 文件。

部署脚本 `deploy/server/deploy.sh` 每次做的事：

1. 检查新包能在服务器上加载数据库驱动，备份数据库；
2. 切换到新版本，旧版本留作 `app.prev`；
3. 用 pm2 重启（服务启动时自己执行数据库迁移）；
4. 健康检查。

重启或健康检查失败时，代码切回旧版本，数据库恢复到部署前的备份，服务照常运行。

---

## 一、第一次部署前（只做一次）

### 1. 服务器

Node 和 pm2 用修仙游戏那套：宝塔「Node.js 版本管理器」装的，在 `/www/server/nodejs/v版本号/bin` 下面。部署脚本会自己找到，不用设置。

要装 rsync，再建目录：

```bash
apt install -y rsync
mkdir -p /www/wwwroot/try-catch
```

- 配置文件 `/www/wwwroot/try-catch/.env` 第一次部署时自动生成，不用自己写。
- 部署脚本找不到 node 或 pm2 时会报错，并提示你在 `/www/wwwroot/try-catch/deploy.env` 里补路径，写法同修仙游戏的 `deploy.env`。

### 2. 宝塔站点（反向代理 + HTTPS）

1. 网站 → 添加站点：填 Try Catch 的域名，PHP 版本选「纯静态」。
2. 站点设置 → 反向代理 → 添加：目标 URL `http://127.0.0.1:8790`，发送域名 `$host`。
3. 站点设置 → SSL → Let's Encrypt 申请证书，打开「强制 HTTPS」。
4. 防火墙和安全组**不要**放行 8790：服务只监听本机，统一由 nginx 对外。

### 3. GitHub 仓库设置

打开 try-catch 仓库的 Settings → Secrets and variables → Actions，填这几项：

| 类型 | 名称 | 值 |
|---|---|---|
| Secret | `SERVER_HOST` | 服务器 IP 或域名 |
| Secret | `SERVER_USER` | 部署用户，例如 `root` |
| Secret | `SERVER_SSH_KEY` | SSH 私钥文件的完整内容 |
| Secret | `SERVER_PORT` | SSH 端口，是 22 可以不填 |
| Variable | `DEPLOY_SERVER` | `true` |
| Variable | `SERVER_APP_DIR` | `/www/wwwroot/try-catch`，就是这个值可以不填 |

- 值和修仙游戏仓库里填的一样。
- SSH 私钥可以用修仙游戏那一把（`xiuxian_deploy` 文件）。GitHub 上保存过的 Secret 看不到内容，要从你电脑上的那个文件里复制。
- 私钥文件找不到了，就重新生成一把：
  ```bash
  ssh-keygen -t ed25519 -f trycatch_deploy -N "" -C "github-deploy"
  ```
  再把 `trycatch_deploy.pub` 的内容追加到服务器上部署用户的 `~/.ssh/authorized_keys`。
- `DEPLOY_SERVER` 没设成 `true` 之前，推送 `main` 只会跳过部署，不会报错。

### 4. 第一次部署

上面都配好后，推送一次 `main`。或者在 GitHub 的 Actions → Deploy → Run workflow 手动运行，可以选分支。

部署成功后：

- 打开 `https://你的域名/` 应该能看到游戏；
- `https://你的域名/api/health` 应该返回 `{"ok":true,"version":"0.3.0",...}`。

---

## 二、日常

- **更新**：推送 `main` 就行，部署进度在 GitHub 的 Actions 页面看。
- **日志**：`pm2 logs try-catch`
- **在服务器的命令行里用 node、pm2**：宝塔装的 Node 不在默认路径里，先执行一次 `export PATH="/www/server/nodejs/v24.21.0/bin:$PATH"`（版本号换成 `ls /www/server/nodejs/` 看到的那个）。
- **重启**：`pm2 restart try-catch`

### 运维命令

都在 `/www/wwwroot/try-catch` 里执行：

```bash
cd /www/wwwroot/try-catch
node --env-file=.env app/dist-server/admin.js info                          # 数据库路径、表结构版本、创建时间
node --env-file=.env app/dist-server/admin.js backup                        # 立刻备份一次，打印备份文件路径
node --env-file=.env app/dist-server/admin.js list-users                    # 列出用户
node --env-file=.env app/dist-server/admin.js reset-password 用户名 新密码   # 重置密码（至少 6 位），这个人所有设备都要重新登录
node --env-file=.env app/dist-server/admin.js delete-user 用户名 --yes      # 删除用户和他的存档；不加 --yes 只提示，不删除
```

- 用户名不区分大小写。
- 玩家忘了密码，就用 `reset-password` 给他一个新密码，再告诉他。
- 命令行里的密码会留在 shell 历史里，用完可以执行 `history -c` 清掉。
- 删除用户不可恢复，想留底先执行 `backup`。

### 备份

- **每天自动备份**：每天 04:00（北京时间）备份到 `data/backups/`，只保留最近 7 份。
- **部署前自动备份**：每次部署前备份到 `backups/`，只保留最近 14 份。

### 恢复数据库

会丢掉备份时间之后的所有数据，先确认要恢复哪一份：

```bash
cd /www/wwwroot/try-catch
ls backups data/backups                     # 找到要恢复的备份
pm2 stop try-catch
mkdir -p data/broken && mv data/try-catch.db* data/broken/   # 数据库连同 -wal、-shm 一起挪走留底
cp backups/某个备份.db data/try-catch.db
pm2 start try-catch
```

- 数据库是 WAL 模式，`-wal`、`-shm` 是它的配套文件，要和主文件一起挪走。
- 只覆盖主文件、留下旧的 `-wal` 的话，旧的改动会被接到备份后面，数据就乱了。
- 确认恢复好了以后，`data/broken/` 可以删掉。

### 手动回滚代码

```bash
cd /www/wwwroot/try-catch && mv app app.bad && mv app.prev app && pm2 restart try-catch
```

### 配置

`.env` 是第一次部署时自动生成的，内容如下：

```
PORT=8790
HOST=127.0.0.1
DB_PATH=data/try-catch.db
STATIC_DIR=app/dist
BACKUP_DIR=data/backups
```

- 路径都相对于 `/www/wwwroot/try-catch`。
- 改了端口要同时改宝塔里的反向代理。
- 改完执行 `pm2 restart try-catch` 生效。

## 目录结构

```
/www/wwwroot/try-catch/
  .env                配置
  deploy.env          （可选）给部署脚本补 PATH
  app/                当前版本（dist/ 页面、dist-server/ 服务端、node_modules/ 数据库驱动、deploy.sh）
  app.prev/           上一个版本
  upload/             上传用的中转目录（每次部署只往这里传有改动的文件），不要删
  data/try-catch.db   数据库
  data/backups/       每天的自动备份
  backups/            每次部署前的备份
```
