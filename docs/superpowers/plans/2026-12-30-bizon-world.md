# BIZON World Implementation Plan

> **For agentic workers:** Use subagent-driven-development for isolated modules and executing-plans for integration. Steps use checkbox syntax for tracking.

**Goal** — интерактивная DSR158 с четырьмя ландшафтами на GitHub Pages.
**Architecture** — одна сцена, один экземпляр колеса, заменяемые объекты локации, постоянное состояние орбиты.
**Tech Stack** — Three.js 0.186.0, TypeScript, Vite, Playwright, Vitest.

## Global Constraints

- GLB 2 065 560 байт. Не менять геометрию или данные модели.
- Ресурсы локальные. Сборка Vite с относительными путями. Названия сред snow, mud, sand, road.
- Публикация только в mrdudekowski/bizon-world. Изолированный клон, нет активов CMS или исходников Blender.

### 1. Сцена и ввод
- [x] Импортировать тесты движения, орбиты, зума, кольца и студии в src. Проверить отсутствие реализации через npm test.
- [x] Подключить модули Three.js в src/tireViewer.ts и файлы public/models. Проверить через node scripts/hero-tire/check.mjs и npm test.
- [x] Сохранить в Git проверенную модель и просмотрщик.

### 2. Ландшафты и материал
- [x] В src/props.ts реализовать createProps(kind, compact, height) для объектов окружения. В src/coating.ts добавить createCoating(meshes) для резины. Проверить освобождение ресурсов и сохранение исходного шейдера.
- [x] В src/world.ts собрать ландшафт, панораму, частицы и тени. Перенести смену среды в setWorld(kind), сохраняя орбиту. Проверить смену подряд и возврат к снегу с одним запросом GLB.
- [x] Сохранить в Git эффекты и локальные карты с указанием источников.

### 3. Интерфейс и выпуск
- [x] В index.html, src/main.ts и src/style.css собрать полноэкранный вид и управление. В scripts/verify.mjs проверить через Playwright, что после нажатия «Песок» выбран этот режим и WebGL рисует кадры. Проверить жесты и отказ загрузки.
- [x] Запустить npm run build и серию замеров исходной и изменённой сцены на одинаковых размерах. Просмотреть кадры и исправить артефакты.
- [ ] Зафиксировать изменения, отправить ветку main, настроить Pages и подтвердить на публичном URL загрузку GLB и переключение всех сред.
