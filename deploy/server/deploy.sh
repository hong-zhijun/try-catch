#!/usr/bin/env bash
# 服务器端部署脚本：GitHub Actions 把构建好的包传到 <HOME>/incoming/ 后，通过 SSH 调用这个脚本。
#   1. 检查新包能在这台服务器上加载数据库驱动，备份数据库
#   2. 切换版本（旧版保留为 app.prev）
#   3. pm2 重启（服务启动时自己执行数据库迁移）
#   4. 健康检查；失败就切回旧版本，数据库也恢复到部署前的备份
# 目录：<HOME>/app（当前版本）、<HOME>/.env、<HOME>/data/try-catch.db、<HOME>/backups/（部署前的备份）
set -euo pipefail

INCOMING="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="$(dirname "$INCOMING")"
APP="$HOME_DIR/app"
PREV="$HOME_DIR/app.prev"
NAME="${PM2_NAME:-try-catch}"
ENV_FILE="$HOME_DIR/.env"
BACKUPS="$HOME_DIR/backups"
KEEP_BACKUPS=14

# 非交互 SSH 的 PATH 可能不含 node / pm2 的目录；需要时在 <HOME>/deploy.env 里补 PATH。
[ -f "$HOME_DIR/deploy.env" ] && . "$HOME_DIR/deploy.env"
export PATH="$PATH:/usr/local/bin:/usr/bin"
# 还找不到 pm2：用宝塔「Node.js 版本管理器」装的 Node（/www/server/nodejs/v*/bin，挑版本最新的）
if ! command -v pm2 >/dev/null 2>&1; then
  for dir in $(ls -d /www/server/nodejs/v*/bin 2>/dev/null | sort -V -r); do
    if [ -x "$dir/pm2" ]; then
      export PATH="$dir:$PATH"
      break
    fi
  done
fi
for cmd in node pm2 curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "!!! 找不到 $cmd：在 $HOME_DIR/deploy.env 里写 export PATH=\"它所在的目录:\$PATH\""
    exit 1
  fi
done
echo "==> node $(node -v)，pm2 $(pm2 -v)"

cd "$HOME_DIR"

# 第一次部署：生成默认配置。路径都相对于 <HOME>，页面在 app/dist。
if [ ! -f "$ENV_FILE" ]; then
  echo "==> 生成默认配置 $ENV_FILE"
  cat > "$ENV_FILE" <<'EOF'
PORT=8790
HOST=127.0.0.1
DB_PATH=data/try-catch.db
STATIC_DIR=app/dist
BACKUP_DIR=data/backups
EOF
fi

env_value() {
  grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | tr -d '"'"'"' '
}
PORT="$(env_value PORT)"
PORT="${PORT:-8790}"
DB_PATH="$(env_value DB_PATH)"
DB_PATH="${DB_PATH:-data/try-catch.db}"
case "$DB_PATH" in
  /*) DB="$DB_PATH" ;;
  *) DB="$HOME_DIR/$DB_PATH" ;;
esac

echo "==> 检查数据库驱动，备份数据库"
mkdir -p "$BACKUPS"
BACKUP=""
if [ -f "$DB" ]; then
  BACKUP="$BACKUPS/$(date +%Y%m%d-%H%M%S).db"
  # 用新包里的 better-sqlite3 备份：顺便确认它在这台服务器上能加载（Node 版本、系统库对得上）
  (cd "$INCOMING" && node -e '
    const Database = require("better-sqlite3");
    const db = new Database(process.argv[1], { fileMustExist: true });
    db.backup(process.argv[2]).then(() => db.close());
  ' "$DB" "$BACKUP")
  echo "    备份：$BACKUP"
  ls -1t "$BACKUPS"/*.db | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f
else
  (cd "$INCOMING" && node -e 'new (require("better-sqlite3"))(":memory:").close()')
  echo "    还没有数据库（第一次部署），跳过备份"
fi

echo "==> 切换版本"
rm -rf "$PREV" "$HOME_DIR/app.failed"
[ -d "$APP" ] && mv "$APP" "$PREV"
mv "$INCOMING" "$APP"

rollback() {
  echo "!!! $1，回滚到上一版本"
  pm2 stop "$NAME" >/dev/null 2>&1 || true
  rm -rf "$HOME_DIR/app.failed"
  mv "$APP" "$HOME_DIR/app.failed"
  if [ -n "$BACKUP" ]; then
    # 新版本启动时可能已经迁移过数据库，旧版本要用部署前的那份
    cp "$BACKUP" "$DB"
    rm -f "$DB-wal" "$DB-shm"
  fi
  if [ -d "$PREV" ]; then
    mv "$PREV" "$APP"
    pm2 restart "$NAME" --update-env || true
  fi
  exit 1
}

echo "==> 重启服务"
if pm2 describe "$NAME" >/dev/null 2>&1; then
  pm2 reload "$NAME" --update-env || rollback "重启失败"
else
  pm2 start "$APP/dist-server/main.js" --name "$NAME" --cwd "$HOME_DIR" \
    --node-args="--env-file=$ENV_FILE" || rollback "启动失败"
  pm2 save
fi

echo "==> 健康检查"
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "==> 部署完成"
    exit 0
  fi
  sleep 1
done
rollback "健康检查失败"
