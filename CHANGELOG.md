# Changelog

## 0.4.0

- Support DeepSeek Harness 0.4: migrate Cordis client service keys to the `:` separator (`remote:session`, `uiSession:sessionStatus`) and declare the required `uiSession:sessionStatus` injection for 0.3+. Requires DSH `>= 0.4.0-rc.2`.

## 0.3.1

- Rename the Chinese pending label to “待处理” (English: Pending).
- Desktop: Pending moves to the left of Running; both columns keep equal height.
- Mobile: Pending above Running, unchanged.

## 0.3.0

- Rename the product to **Task Bench** (中文：**任务中心**).

## 0.2.2

- Localize the ungrouped-workspace fallback (English now shows “Ungrouped”).
- Refresh plugin metadata descriptions for the unread view.

## 0.2.1

- Task Bench panel with Running / Waiting for you / Unread / All.
- Unread completion state persisted in browser localStorage.
- Default landing on Task Bench; `+ New task` in the header.
- Workspace names on every card; compact empty pending state on narrow screens.
- 6-item pages with load-more on scroll.
