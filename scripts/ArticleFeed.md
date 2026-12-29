# 精选文章更新

正式站的首页和分类页读取同源的 `/data/latest.json`，与其他 API 独立。GitHub Actions 的 Refresh curated articles 每小时第 13 和 43 分钟触发，也可在 main 手动运行。排队可能延迟。

工作流使用原有 RSS 和 WordPress 扫描器、四维评分器，按日期和评分排序，限制单源及单分类篇数。14 天内的旧条目可在部分源离线时保留，同链接同标题的中文编辑字段会复用。新条目默认使用信源原文与摘要，不调用付费模型。首页搜索合并当期文章和已有的历史索引。

至少 3 个来源、5 个不同链接、5 篇不同标题、72 小时内有新文才发布。成功源数只统计有可用候选的来源。失败时不更新扫描时间。只提交 data/latest.json 和 docs/data/latest.json，检查是否已触发 Pages 构建，缺失时补发请求。工作流会等待正式域名的文章数据与本次发布一致，超时则报告失败。页面每 5 分钟及切回前台时复查，超过 3 小时没有成功扫描或最新文章超过 72 小时会提示历史快照。

本地使用 Python 3.11+、feedparser 和 requests。测试命令为 `python3 -m unittest discover -s tests -p test_refresh_articles.py`。在独立副本运行 `python3 scripts/refresh_articles.py` 会更新上述两个文件，不会主动推送。

自建站如继续用 FastAPI，需显式设置 VITE_ARTICLE_SOURCE=api、VITE_API_MODE=true 和带 /api 的 VITE_API_BASE。请先核实服务器的数据库、精选和调度可用。
