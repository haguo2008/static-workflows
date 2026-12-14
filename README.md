# static-workflows

Tailbase 多品牌静态站的**中央可复用工作流**仓库。所有品牌站仓库通过一行调用本仓库的 `pages.yml`，构建与发布逻辑集中维护。

## 内容

| 路径 | 说明 |
| --- | --- |
| `.github/workflows/pages.yml` | 可复用工作流：checkout 客户端仓库 → 拉取本仓库构建脚本 → 构建校验 → 发布 Pages |
| `scripts/build-static.mjs` | 零依赖构建脚本：`src/` → `dist/`，含违规检查 |

## 客户端调用方式

品牌站仓库的 `.github/workflows/deploy.yml`：

```yaml
name: Deploy
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  deploy:
    permissions:
      contents: read
      pages: write
      id-token: write
    uses: haguo2008/static-workflows/.github/workflows/pages.yml@v1
```

## 版本规则

- 当前稳定版本：`v1`
- 修改 `pages.yml` 或 `build-static.mjs` 后：提交 → 打新 tag（`v2`）→ 客户端仓库按需把 `@v1` 改为 `@v2`
- 不要移动或覆盖已发布的 tag，否则所有调用方一并受影响

## 升级同步

`scripts/build-static.mjs` 与模板仓库的 `tools/build-static.mjs` 必须保持一致；改一处时同步另一处，并同时打 tag。

## 注意

- 本仓库必须 **Public**（跨仓库调用可复用工作流的要求）
- 组织迁移后，把调用方 `uses:` 与本工作流内 `repository:` 的 `haguo2008` 统一替换为组织名
