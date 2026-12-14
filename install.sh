#!/usr/bin/env bash
set -euo pipefail

usage='请用 --platform 指定平台，可选 claude-code、codex、cursor。示例：bash -s -- --platform codex'
case "${1:-}" in
  --platform=*) platform="${1#--platform=}" ; shift ;;
  --platform) [[ $# -ge 2 ]] || { echo "$usage" >&2; exit 2; }; platform="$2"; shift 2 ;;
  *) echo "$usage" >&2; exit 2 ;;
esac
[[ $# == 0 ]] || { echo "参数过多" >&2; exit 2; }
case "$platform" in
  claude-code) root="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills"; prompt='/xhs-job-finder' ;;
  codex) root="${CODEX_HOME:-$HOME/.codex}/skills"; prompt='帮我找小红书招聘帖' ;;
  cursor) root="$HOME/.cursor/skills"; prompt='帮我找小红书招聘帖' ;;
  *) echo "支持 claude-code、codex、cursor。" >&2; exit 2 ;;
esac
command -v git >/dev/null || { echo "请先安装 Git。" >&2; exit 1; }
repo=https://github.com/phi1220/xhs-job-finder.git
dest="$root/xhs-job-finder"
mkdir -p "$root"
if [[ -e "$dest" ]]; then
  [[ -d "$dest/.git" && "$(git -C "$dest" remote get-url origin)" == "$repo" ]] || {
    echo "目标目录已有其他内容，请检查 $dest" >&2; exit 1;
  }
  [[ "$(git -C "$dest" symbolic-ref --short HEAD)" == main && -z "$(git -C "$dest" status --porcelain)" ]] || {
    echo "已有安装含本地改动或切换了分支，请先检查 $dest" >&2; exit 1;
  }
  git -C "$dest" pull --ff-only origin main
else
  git clone --depth 1 --branch main "$repo" "$dest"
fi
printf '已安装到 %s\n打开新的 %s 会话，输入「%s」，或者说「帮我找小红书招聘帖」。\n' "$dest" "$platform" "$prompt"
